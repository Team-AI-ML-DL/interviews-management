import { Alert, Linking } from "react-native";
import type { DocumentAccess } from "./types";

/** Ask the API for a freshly signed URL, then hand it to the OS (browser / PDF viewer).
 * The URL is never cached, so the same button works no matter how long the screen has
 * been open. */
export async function openDocument(getAccess: () => Promise<DocumentAccess>): Promise<void> {
  try {
    const { url } = await getAccess();
    await Linking.openURL(url);
  } catch (e) {
    Alert.alert("Couldn't open document", e instanceof Error ? e.message : "Please try again.");
  }
}
