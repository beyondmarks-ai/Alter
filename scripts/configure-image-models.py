"""Configure seven requested image models without replacing existing app settings."""
import json
from pathlib import Path
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]
AZ = shutil.which("az")
GCLOUD = shutil.which("gcloud")
assert AZ and GCLOUD, "Azure CLI and gcloud are required"


def azure(*args):
    result = subprocess.run([AZ, *args, "-o", "json"], capture_output=True, text=True, timeout=90, check=True)
    return json.loads(result.stdout)


account = "rkmai-astra-617db5-eastus2"
group = "rg-astra-docx-sample"
endpoint = azure("cognitiveservices", "account", "show", "-g", group, "-n", account)["properties"]["endpoint"].rstrip("/")
key = azure("cognitiveservices", "account", "keys", "list", "-g", group, "-n", account)["key1"]
assert key and "\n" not in key
key_env = "AZURE_FOUNDRY_RKMAI_ASTRA_617DB5_EASTUS2_KEY"
models = [
    {"id": "gpt-image-2", "label": "GPT Image 2", "provider": "azure", "deployment": "gpt-image-2", "endpoint": endpoint, "keyEnv": key_env},
    {"id": "gpt-image-2.5-flare", "label": "GPT Image 2.5 Flare", "provider": "azure", "deployment": "gpt-image-2-5-flare", "endpoint": endpoint, "keyEnv": key_env},
]
models.extend({"id": name, "label": label, "provider": "google"} for name, label in [
    ("gemini-nano-banana-2.1", "Nano Banana 2.1"),
    ("gemini-3-pro-image", "Gemini 3 Pro Image"),
    ("gemini-3.1-flash-image", "Gemini 3.1 Flash Image"),
    ("gemini-3.1-flash-lite-image", "Gemini 3.1 Flash Lite Image"),
    ("gemini-2.5-flash-image", "Gemini 2.5 Flash Image"),
])
assert len(models) == 7 and len({model["id"] for model in models}) == 7
deployments = azure("cognitiveservices", "account", "deployment", "list", "-g", group, "-n", account)
for model in models[:2]:
    assert any(value["name"] == model["deployment"] and value["properties"]["provisioningState"] == "Succeeded" for value in deployments), "Requested Azure image deployment is unavailable"
env_path = ROOT / ".env.local"
settings = {key_env: key, "GCP_IMAGE_PROJECT": "project-8eeef9d3-080a-4f49-95e", "GCP_GCLOUD_PATH": GCLOUD}
lines = env_path.read_text(encoding="utf-8").splitlines()
lines = [line for line in lines if line.partition("=")[0] not in settings]
lines.extend(name + "=" + value for name, value in settings.items())
env_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
(ROOT / "lib" / "image-models.json").write_text(json.dumps(models, indent=2) + "\n", encoding="utf-8")
print("Configured seven image models; preserved existing settings and did not print credentials.")
