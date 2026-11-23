"""Read cloud image model metadata without changing config or invoking models."""
import concurrent.futures
import datetime
import json
from pathlib import Path
import re
import shutil
import subprocess
import urllib.error
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
AZ, GCLOUD = shutil.which("az"), shutil.which("gcloud")
assert AZ and GCLOUD, "Azure CLI and gcloud are required"


def cli(program, *args):
    result = subprocess.run([program, *args], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
    if result.returncode:
        message = re.sub(r"[\w.+-]+@[\w.-]+", "[account]", result.stderr.strip())
        raise RuntimeError(message)
    return result.stdout


def az(*args):
    return json.loads(cli(AZ, *args, "-o", "json"))


def image_model(name, capabilities=None):
    return bool(re.search(r"gpt-image|dall[.-]?e|flux|imagen|imagegeneration|image-generation|stable.diffusion|stable-image|gemini.*image|nano-banana|qwen.*image|glm-image|hidream|virtual-try-on|instruct-pix2pix|control-net|instant-id|models/lama$|ideogram|recraft|bria|pixart|playground|sana", name, re.I)) or any(
        "image" in key.lower() and ("generation" in key.lower() or "edit" in key.lower()) and str(value).lower() == "true"
        for key, value in (capabilities or {}).items())


assert image_model("gpt-image-2") and image_model("gemini-3-pro-image-preview")
assert image_model("qwen-image-edit") and image_model("glm-image")
assert not image_model("multimodalembedding") and not image_model("gpt-6.1-sol", {"imageInputs": "true"})


def garden_image(model):
    tasks = [value["value"] for value in model.get("supportedActions", {}).get("deploy", {}).get("containerSpec", {}).get("env", []) if value["name"] == "TASK"]
    return image_model(model.get("name", "")) or any(task.startswith(("text-to-image", "image-edit", "image-inpainting")) or task in ("conditioned-super-res", "controlnet", "instant-id", "instruct-pix2pix") for task in tasks)


assert garden_image({"name": "publishers/google/models/gemini-nano-banana-2.1"})
assert not garden_image({"name": "publishers/meta/models/imagebind"})


def azure_account(account):
    common = ["--subscription", account["subscription"], "-g", account["resourceGroup"], "-n", account["name"]]
    result = {key: account[key] for key in ("name", "subscription", "resourceGroup", "location", "kind")}
    for operation in ("deployment", "catalog"):
        try:
            values = az("cognitiveservices", "account", *( ["deployment", "list"] if operation == "deployment" else ["list-models"] ), *common)
            rows = []
            for value in values:
                model = value.get("properties", {}).get("model", {}) if operation == "deployment" else value
                if not image_model(model.get("name", ""), model.get("capabilities")): continue
                row = {key: model.get(key) for key in ("name", "version", "format", "capabilities", "lifecycleStatus") if model.get(key) is not None}
                if operation == "deployment": row.update(deployment=value["name"], state=value["properties"].get("provisioningState"), sku=value.get("sku"))
                else: row["skus"] = [{"name": sku["name"], "usageName": sku.get("usageName"), "deprecationDate": sku.get("deprecationDate")} for sku in model.get("skus", [])]
                rows.append(row)
            result[operation] = rows
        except Exception as error: result[operation + "Error"] = str(error)
    print("AZURE", result["name"], len(result.get("deployment", [])), "image deployments", flush=True)
    return result


subscriptions = [value for value in az("account", "list") if value["state"] == "Enabled"]
accounts = []
for subscription in subscriptions:
    for account in az("cognitiveservices", "account", "list", "--subscription", subscription["id"]):
        if account["kind"] in ("OpenAI", "AIServices"):
            accounts.append({**account, "subscription": subscription["id"]})
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
    azure_accounts = list(pool.map(azure_account, accounts))
quotas = []
for subscription, region in sorted({(value["subscription"], value["location"]) for value in accounts}):
    try:
        rows = az("cognitiveservices", "usage", "list", "--subscription", subscription, "-l", region)
        quotas.append({"subscription": subscription, "region": region, "values": [{"name": value["name"]["value"], "current": value["currentValue"], "limit": value["limit"], "unit": value["unit"]} for value in rows if image_model(value["name"]["value"])]})
    except Exception as error: quotas.append({"subscription": subscription, "region": region, "error": str(error)})

projects = json.loads(cli(GCLOUD, "projects", "list", "--format=json(projectId,name,lifecycleState)"))
for project in projects:
    enabled = json.loads(cli(GCLOUD, "services", "list", "--enabled", "--project=" + project["projectId"], "--filter=name:aiplatform.googleapis.com", "--format=json(name,state)"))
    project["vertexEnabled"] = bool(enabled)
enabled_projects = [project for project in projects if project["vertexEnabled"]]
catalog, gcp_resources = [], []
if enabled_projects:
    billing_project = enabled_projects[0]["projectId"]
    catalog = json.loads(cli(GCLOUD, "ai", "model-garden", "models", "list", "--project=" + billing_project, "--billing-project=" + billing_project, "--limit=unlimited", "--format=json"))
    token = cli(GCLOUD, "auth", "print-access-token").strip()

    def get(url):
        request = urllib.request.Request(url, headers={"Authorization": "Bearer " + token, "x-goog-user-project": billing_project})
        with urllib.request.urlopen(request, timeout=45) as response: return json.load(response)

    def paged(url, key):
        values, next_url = [], url
        while next_url:
            data = get(next_url)
            values.extend(data.get(key, []))
            next_url = url + ("&" if "?" in url else "?") + urllib.parse.urlencode({"pageToken": data["nextPageToken"]}) if data.get("nextPageToken") else None
        return values

    def region_resources(task):
        project, region = task
        host = "aiplatform.googleapis.com" if region == "global" else region + "-aiplatform.googleapis.com"
        result = {"project": project, "region": region}
        for resource in ("endpoints", "models"):
            try:
                rows = paged(f"https://{host}/v1/projects/{project}/locations/{region}/{resource}", resource)
                result[resource] = [{"name": row["name"], "displayName": row.get("displayName"), **({"deployedModels": [{key: model.get(key) for key in ("id", "displayName", "model", "modelVersionId")} for model in row.get("deployedModels", [])]} if resource == "endpoints" else {})} for row in rows]
            except urllib.error.HTTPError as error: result[resource + "Error"] = "HTTP " + str(error.code)
            except Exception as error: result[resource + "Error"] = type(error).__name__
        return result

    tasks = []
    for project in enabled_projects:
        regions = paged(f"https://aiplatform.googleapis.com/v1/projects/{project['projectId']}/locations", "locations")
        project["regionsChecked"] = [value["locationId"] for value in regions]
        tasks.extend((project["projectId"], value["locationId"]) for value in regions)
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        gcp_resources = list(pool.map(region_resources, tasks))

image_catalog = [value for value in catalog if garden_image(value)]
report = {"checkedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(), "azure": {"subscriptions": [{"name": value["name"], "id": value["id"]} for value in subscriptions], "accounts": azure_accounts, "quotas": quotas}, "gcp": {"projects": projects, "catalogCount": len(catalog), "imageCatalog": image_catalog, "resources": gcp_resources}}
(ROOT / "evidence" / "image-model-inventory.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
print("GCP", len(catalog), "catalog entries;", len(image_catalog), "image candidates;", len(gcp_resources), "regions checked", flush=True)
