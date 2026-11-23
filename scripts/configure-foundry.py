"""Generate the model allowlist and server-only credentials from Azure CLI."""
import json
from discover_foundry import az_json, ROOT


if __name__ == "__main__":
    inventory = json.loads((ROOT / "evidence" / "azure-inventory.json").read_text(encoding="utf-8"))
    preferred = ["railguardai617db570", "stagehand-foundry-617db570", "rkmai-astra-617db5-260908", "synopsis-resource", "dyslexia-ai-617db5"]
    accounts = sorted(inventory, key=lambda a: preferred.index(a["account"]) if a["account"] in preferred else 99)
    selected = {}
    for account in accounts:
        for deployment in account["deployments"]:
            name = deployment["model"]
            if deployment["state"] != "Succeeded" or not (name.startswith(("gpt-6", "gpt-5", "gpt-4.1", "claude-"))):
                continue
            selected.setdefault(name, (account, deployment))
    primary = next(a for a in accounts if a["account"] == "railguardai617db570")
    current = az_json("cognitiveservices", "account", "deployment", "list", "-g", primary["resourceGroup"], "-n", primary["account"])
    new_sol = next(d for d in current if d["properties"]["model"]["name"] == "gpt-6.2-sol" and d["properties"]["provisioningState"] == "Succeeded")
    selected["gpt-6.2-sol"] = (primary, {"deployment": new_sol["name"], "version": new_sol["properties"]["model"]["version"]})
    env = []
    models = []
    credentials = {}
    for name in sorted(selected, reverse=True):
        account, deployment = selected[name]
        key_env = "AZURE_FOUNDRY_" + account["account"].replace("-", "_").upper() + "_KEY"
        if key_env not in credentials:
            key = az_json("cognitiveservices", "account", "keys", "list", "-g", account["resourceGroup"], "-n", account["account"])["key1"]
            assert key and "\n" not in key
            credentials[key_env] = key
            env.append(f"{key_env}={key}")
        efforts = ["low", "medium", "high", "xhigh"]
        if name.startswith(("gpt-6", "gpt-5.6")):
            efforts.append("max")
        if name.startswith("gpt-4"):
            efforts = ["standard"]
        if name.startswith("claude"):
            efforts = ["low", "medium", "high", "max"]
        label = name.replace("gpt-", "GPT-", 1).replace("-", " ", 1) if not name.startswith("gpt-") else "GPT-" + name[4:].replace("-", " ").title()
        if name.startswith("claude"):
            label = name.replace("-", " ").title()
        endpoint = account["endpoint"]
        if name.startswith("claude"):
            endpoint = az_json("cognitiveservices", "account", "show", "-g", account["resourceGroup"], "-n", account["account"])["properties"]["endpoints"]["AI Foundry API"]
        models.append({"id": name, "label": label, "deployment": deployment["deployment"], "version": deployment["version"],
                       "endpoint": endpoint.rstrip("/"), "keyEnv": key_env,
                       "provider": "anthropic" if name.startswith("claude") else "openai", "efforts": efforts})
    (ROOT / "lib").mkdir(exist_ok=True)
    (ROOT / "lib" / "models.json").write_text(json.dumps(models, indent=2) + "\n", encoding="utf-8")
    (ROOT / ".env.local").write_text("\n".join(env) + "\n", encoding="utf-8")
    print(f"Configured {len(models)} chat models and {len(credentials)} server-only credentials. Keys were not printed.")
