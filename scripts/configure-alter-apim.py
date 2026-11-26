"""Configure Alter-only APIM routes without modifying the existing student APIs."""
import json
import pathlib
import subprocess
import tempfile
import xml.etree.ElementTree as ET

root = pathlib.Path(__file__).resolve().parents[1]
dashboard = pathlib.Path("D:/Workshop")
base = "https://management.azure.com/subscriptions/617db570-27f6-43a2-8d98-7b067bc2336b/resourceGroups/rg-astra-docx-sample/providers/Microsoft.ApiManagement/service/codex-apim-617db5"
version = "?api-version=2024-05-01"
models = json.loads((dashboard / "lib/alter-models.json").read_text(encoding="utf-8"))

def environment(path):
    values = {}
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            name, value = line.split("=", 1)
            values[name.strip()] = value.strip().strip('"').strip("'")
    return values

def arm(method, path, body=None):
    temporary = None
    output = tempfile.NamedTemporaryFile(prefix="alter-arm-result-", suffix=".json", delete=False)
    output.close()
    try:
        args = ["az.cmd", "rest", "--method", method, "--url", base + path + version, "--output-file", output.name]
        if body is not None:
            temporary = tempfile.NamedTemporaryFile(prefix="alter-apim-", suffix=".json", delete=False)
            temporary.write(json.dumps(body).encode("utf-8")); temporary.close()
            args += ["--body", "@" + temporary.name, "--headers", "Content-Type=application/json"]
        result = subprocess.run(args, capture_output=True, text=True)
        if result.returncode:
            raise RuntimeError("Azure operation failed: " + method + " " + path)
        text = pathlib.Path(output.name).read_text(encoding="utf-8-sig").strip()
        return json.loads(text) if text.startswith("{") else {}
    finally:
        if temporary: pathlib.Path(temporary.name).unlink(missing_ok=True)
        pathlib.Path(output.name).unlink(missing_ok=True)

keys = environment(root / ".env.local")
for name in sorted({model["keyEnv"] for model in models if model["provider"] != "google"}):
    if not keys.get(name): raise RuntimeError("Missing server credential: " + name)
    identifier = "alter-" + name.lower().replace("_", "-")
    arm("put", "/namedValues/" + identifier, {"properties": {"displayName": identifier, "secret": True, "value": keys[name]}})

arm("put", "/apis/alter", {"properties": {"displayName": "Alter authorized model gateway", "path": "alter", "protocols": ["https"], "subscriptionRequired": True, "serviceUrl": "https://invalid.example"}})
arm("put", "/apis/alter/policies/policy", {"properties": {"format": "rawxml", "value": '<policies><inbound><base /><set-header name="Ocp-Apim-Subscription-Key" exists-action="delete" /></inbound><backend><base /></backend><outbound><base /></outbound><on-error><base /></on-error></policies>'}})

for model in models:
    identifier = model["id"].replace(".", "-")
    operation = "/apis/alter/operations/" + identifier
    arm("put", operation, {"properties": {"displayName": model["label"], "method": "POST", "urlTemplate": "/" + model["id"], "responses": []}})
    policy = ET.Element("policies")
    inbound = ET.SubElement(policy, "inbound"); ET.SubElement(inbound, "base")
    google = model["provider"] == "google"
    anthropic = model["provider"] == "anthropic"
    endpoint = "https://vertex-gateway-617db5.azurewebsites.net/api/vertex" if google else model["endpoint"]
    ET.SubElement(inbound, "set-backend-service", {"base-url": endpoint})
    path = "/generate/" + model["id"] if google else "/anthropic/v1/messages" if anthropic else "/openai/v1/images/generations" if model["kind"] == "image" else "/openai/v1/responses"
    ET.SubElement(inbound, "rewrite-uri", {"template": path, "copy-unmatched-params": "false"})
    header = "x-functions-key" if google else "x-api-key" if anthropic else "api-key"
    name = "vertex-function-key" if google else "alter-" + model["keyEnv"].lower().replace("_", "-")
    ET.SubElement(ET.SubElement(inbound, "set-header", {"name": header, "exists-action": "override"}), "value").text = "{{" + name + "}}"
    if anthropic: ET.SubElement(ET.SubElement(inbound, "set-header", {"name": "anthropic-version", "exists-action": "override"}), "value").text = "2023-06-01"
    if not google:
        ET.SubElement(inbound, "set-body").text = '@{ var body = context.Request.Body.As<Newtonsoft.Json.Linq.JObject>(preserveContent: true); body["model"] = "' + model["deployment"] + '"; return body.ToString(); }'
    for section in ["backend", "outbound", "on-error"]: ET.SubElement(ET.SubElement(policy, section), "base")
    arm("put", operation + "/policies/policy", {"properties": {"format": "rawxml", "value": ET.tostring(policy, encoding="unicode")}})
    print("Configured", model["id"])

subscription = arm("put", "/subscriptions/alter-dashboard", {"properties": {"displayName": "Alter dashboard backend only", "scope": base.replace("https://management.azure.com", "") + "/apis/alter", "state": "active", "allowTracing": False}})
secret = arm("post", "/subscriptions/alter-dashboard/listSecrets")["primaryKey"]
path = dashboard / ".env.local"
lines = [line for line in path.read_text(encoding="utf-8-sig").splitlines() if not line.startswith("APIM_ALTER_SUBSCRIPTION_KEY=")]
path.write_text("\n".join(lines + ["APIM_ALTER_SUBSCRIPTION_KEY=" + secret]) + "\n", encoding="utf-8")
print("Saved the dedicated gateway credential in the dashboard's ignored server environment.")
