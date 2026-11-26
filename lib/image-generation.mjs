import { execFile } from "node:child_process";
import { isAbsolute } from "node:path";
import { promisify } from "node:util";
import models from "./image-models.json" with { type: "json" };
import { FoundryError } from "./foundry.mjs";
import { dashboardContext, dashboardModelFetch } from "./dashboard-account.mjs";

export { models };

export function validateImageRequest(value) {
  const model = models.find(model => model.id === value?.model);
  if (!model) throw new FoundryError("Choose an available image model.", 400);
  if (typeof value.prompt !== "string" || !value.prompt.trim() || value.prompt.length > 4000) throw new FoundryError("Describe your image in 1–4,000 characters.", 400);
  return { model, prompt: value.prompt.trim() };
}

async function googleToken() {
  const cli = process.env.GCP_GCLOUD_PATH;
  if (!cli || !isAbsolute(cli) || /["&|<>%\r\n]/.test(cli)) throw new FoundryError("Google image authentication isn't configured.", 503);
  const env = Object.fromEntries(["PATH", "PATHEXT", "ComSpec", "SystemRoot", "WINDIR", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "HOMEDRIVE", "HOMEPATH", "ProgramFiles", "ProgramFiles(x86)", "ProgramData", "CLOUDSDK_CONFIG", "CLOUDSDK_PYTHON", "TEMP", "TMP"].filter(key => process.env[key]).map(key => [key, process.env[key]]));
  try {
    const { stdout } = await promisify(execFile)(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", `""${cli}" auth print-access-token"`], { env, windowsHide: true, windowsVerbatimArguments: true, timeout: 30_000, maxBuffer: 16_384 });
    const token = stdout.trim();
    if (!token || /\s/.test(token) || token.length > 4000) throw new Error("Invalid token");
    return token;
  } catch { throw new FoundryError("Google authentication is unavailable. Sign in with gcloud on this server and try again.", 503); }
}

export async function generateImage({ model, prompt }, signal, tokenProvider = googleToken) {
  const azure = model.provider === "azure";
  const key = dashboardContext() ? "" : azure ? process.env[model.keyEnv] : await tokenProvider();
  if (!key && !dashboardContext()) throw new FoundryError(`${model.label} isn't configured on this server.`, 503);
  const project = process.env.GCP_IMAGE_PROJECT;
  if (!azure && !dashboardContext() && !/^[a-z][a-z\d-]{4,61}[a-z\d]$/.test(project || "")) throw new FoundryError("Google image project isn't configured.", 503);
  signal?.throwIfAborted();
  const url = azure ? `${model.endpoint}/openai/v1/images/generations` : `https://aiplatform.googleapis.com/v1/projects/${project}/locations/global/publishers/google/models/${model.id}:generateContent`;
  const body = azure
    ? { model: model.deployment, prompt, n: 1, size: "1024x1024", quality: "low", output_format: "png" }
    : { contents: [{ role: "user", parts: [{ text: `Generate one image for this request:\n${prompt}` }] }], generationConfig: { responseModalities: ["TEXT", "IMAGE"], candidateCount: 1, imageConfig: { aspectRatio: "1:1" } } };
  let response;
  try {
    response = await dashboardModelFetch(model, body, signal) || await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...(azure ? { "api-key": key } : { Authorization: `Bearer ${key}`, "x-goog-user-project": project }) }, body: JSON.stringify(body), signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new FoundryError(`${model.label} couldn't be reached. Please try again.`, 502);
  }
  const reader = response.body?.getReader();
  const chunks = [];
  let size = 0;
  if (!reader) throw new FoundryError("The image provider returned an empty response.");
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.byteLength;
    if (size > 24 * 1024 * 1024) { await reader.cancel(); throw new FoundryError("The generated image exceeds the supported size.", 413); }
    chunks.push(chunk.value);
  }
  let data;
  try { data = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new FoundryError("The image provider returned an unreadable response."); }
  if (!response.ok) {
    if (dashboardContext()) throw new FoundryError(data?.error?.message || data?.error || "The dashboard couldn't generate the image.", [401, 402, 403, 429, 503].includes(response.status) ? response.status : 502);
    const code = String(data?.error?.code || data?.error?.status || "request_failed").replace(/[^a-zA-Z\d_-]/g, "").slice(0, 80);
    const hint = response.status === 429 ? "Wait and try again; the model's quota is busy." : response.status === 403 ? "This account needs access to this image model." : "Try again or choose another image model.";
    throw new FoundryError(`${model.label}: ${response.status} (${code}). ${hint}`, response.status === 429 ? 429 : 502);
  }
  const parts = data.candidates?.[0]?.content?.parts || [];
  const inline = parts.find(part => !part.thought && part.inlineData?.data)?.inlineData;
  const encoded = azure ? data.data?.[0]?.b64_json : inline?.data;
  if (typeof encoded !== "string" || !encoded) {
    const reason = (azure ? "" : parts.filter(part => !part.thought).map(part => part.text || "").join(" ")).trim().slice(0, 300);
    throw new FoundryError(reason ? `${model.label} returned no image: ${reason}` : `${model.label} returned no image. The prompt may be unsupported or blocked.`, 422);
  }
  if (encoded.length > 14 * 1024 * 1024 || !/^[A-Za-z\d+/]+={0,2}$/.test(encoded)) throw new FoundryError("The image provider returned an invalid or oversized image.");
  const buffer = Buffer.from(encoded, "base64");
  if (!buffer.length || buffer.length > 10 * 1024 * 1024) throw new FoundryError("Generated images must be no larger than 10 MB.", 413);
  const type = azure ? "image/png" : inline.mimeType;
  const extension = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" }[type];
  if (!extension) throw new FoundryError("The image provider returned an unsupported image format.");
  return { buffer, type, extension };
}
