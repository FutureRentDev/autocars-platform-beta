import Constants from "expo-constants";
import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import {
  ApiError,
  brand,
  notificationRoute,
  type ApiClient,
} from "@autocars/core";
const openedResponses = new Set<string>();
const key = `${brand.slug}.pushSubscription`;
const preferenceKey = `${brand.slug}.pushPreference`;
export const nativePushAvailable =
  Constants.executionEnvironment !== "storeClient" && Platform.OS !== "web";

let pushOperation = Promise.resolve();
let registeredSession: string | null = null;
function queuePushOperation<T>(operation: () => Promise<T>) {
  const result = pushOperation.then(operation);
  pushOperation = result.then(
    () => {},
    () => {},
  );
  return result;
}

async function nativePushPermission(prompt: boolean) {
  const notifications = await import("expo-notifications");
  if (Platform.OS === "android")
    await notifications.setNotificationChannelAsync("marketplace", {
      name: "Marketplace updates",
      importance: notifications.AndroidImportance.HIGH,
    });
  const permission = await notifications.getPermissionsAsync();
  if (permission.granted || !prompt || !permission.canAskAgain)
    return permission.granted;
  return (await notifications.requestPermissionsAsync()).granted;
}

async function registerNativePush(api: ApiClient) {
  const session = api.token;
  const projectId =
    Constants.easConfig?.projectId ||
    Constants.expoConfig?.extra?.eas?.projectId;
  if (!projectId)
    throw new ApiError(
      "Link this build to your Expo project before enabling push notifications.",
    );
  const notifications = await import("expo-notifications");
  let token: string;
  try {
    token = (await notifications.getExpoPushTokenAsync({ projectId })).data;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (
      Platform.OS === "android" &&
      /firebase|messaging service|fcm/i.test(message)
    )
      throw new ApiError(
        `Android push could not register with Firebase. Configure google-services.json for ${brand.androidPackage}, upload the matching FCM v1 credential in EAS, then rebuild and reinstall the Android app. Reloading JavaScript cannot add Firebase to an existing build.`,
      );
    throw error;
  }
  if (!session || api.token !== session) return;
  const r = await api.post("/me/push", { platform: "expo", token });
  await SecureStore.setItemAsync(key, r.id);
  registeredSession = session;
  return r.id;
}
export function syncNativePush(api: ApiClient) {
  return queuePushOperation(async () => {
    if (!nativePushAvailable) return;
    const preference = await SecureStore.getItemAsync(preferenceKey);
    if (preference === "disabled") return;
    const permission = await nativePushPermission(preference === null);
    if (preference === null)
      await SecureStore.setItemAsync(preferenceKey, "asked");
    if (permission && api.token && api.token !== registeredSession)
      await registerNativePush(api);
  });
}

export function enableNativePush(api: ApiClient) {
  return queuePushOperation(async () => {
    if (!nativePushAvailable)
      throw new ApiError("Push notifications are unavailable on this device.");
    if (!(await nativePushPermission(true)))
      throw new ApiError("Allow notifications in your device settings.");
    await registerNativePush(api);
    await SecureStore.setItemAsync(preferenceKey, "asked");
  });
}

export function disableNativePush(api: ApiClient, remember = true) {
  return queuePushOperation(async () => {
    const id = await SecureStore.getItemAsync(key);
    if (id) await api.delete(`/me/push/${id}`);
    await SecureStore.deleteItemAsync(key);
    registeredSession = null;
    if (remember) await SecureStore.setItemAsync(preferenceKey, "disabled");
  });
}
export async function listenForNotifications(onOpen: (path: string) => void) {
  if (!nativePushAvailable) return () => {};
  const n = await import("expo-notifications");
  n.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
  const open = (response: any) => {
    const path = response?.notification?.request?.content?.data?.path;
    const id = response?.notification?.request?.identifier;
    if (!notificationRoute(path) || (id && openedResponses.has(id))) return;
    if (id) {
      openedResponses.add(id);
      if (openedResponses.size > 100)
        openedResponses.delete(openedResponses.values().next().value!);
    }
    onOpen(path);
  };
  const sub = n.addNotificationResponseReceivedListener(open);
  try {
    const previous = await n.getLastNotificationResponseAsync();
    if (previous) {
      open(previous);
      await n.clearLastNotificationResponseAsync();
    }
  } catch (error) {
    sub.remove();
    throw error;
  }
  return () => sub.remove();
}
