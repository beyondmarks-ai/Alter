import { BlobServiceClient } from "@azure/storage-blob";

export function storageContainer() {
  if (!process.env.AZURE_CHAT_STORAGE) throw new Error("Azure storage isn't configured.");
  return BlobServiceClient.fromConnectionString(process.env.AZURE_CHAT_STORAGE, { retryOptions: { maxTries: 2, tryTimeoutInMs: 15_000 } }).getContainerClient(process.env.AZURE_CHAT_CONTAINER || "alter-chats");
}
