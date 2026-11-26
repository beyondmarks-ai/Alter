import AccountGate from "@/components/account-gate";
import models from "@/lib/models.json";
import imageModels from "@/lib/image-models.json";

export default function Page() {
  return <AccountGate models={models.map(({ id, label, efforts }) => ({ id, label, efforts }))} imageModels={imageModels.map(({ id, label }) => ({ id, label }))} />;
}
