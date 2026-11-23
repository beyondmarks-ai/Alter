import ChatDashboard from "@/components/chat-dashboard";
import models from "@/lib/models.json";
import imageModels from "@/lib/image-models.json";

export default function Page() {
  return <ChatDashboard models={models.map(({ id, label, efforts }) => ({ id, label, efforts }))} imageModels={imageModels.map(({ id, label }) => ({ id, label }))} />;
}
