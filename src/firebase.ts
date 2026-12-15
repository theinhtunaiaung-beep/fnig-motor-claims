import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import {
  doc,
  getDocFromServer,
  initializeFirestore,
} from "firebase/firestore";
import firebaseConfig from "../firebase-applet-config.json";

export const BOOTSTRAPPED_ADMIN_EMAIL = "theinhtunaiaung@gmail.com";

const app = initializeApp(firebaseConfig);
export const db = initializeFirestore(
  app,
  {
    experimentalAutoDetectLongPolling: true,
    ignoreUndefinedProperties: true,
  },
  firebaseConfig.firestoreDatabaseId
);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatCloudErrorMessage(
  error: unknown,
  lang: "my" | "en"
): string {
  const raw = error instanceof Error ? error.message : String(error || "");
  let detail = raw;
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (typeof parsed?.error === "string" && parsed.error.trim()) {
      detail = parsed.error;
    }
  } catch {
    // raw is already a plain error message
  }
  const lower = detail.toLowerCase();

  if (lower.includes("quota exceeded") || lower.includes("resource-exhausted")) {
    return lang === "my"
      ? "Cloud Database နေ့စဉ်အသုံးပြုခွင့် Quota ပြည့်သွားပါသည်။ နောက်တစ်နေ့ (Pacific Midnight) တွင် ပြန်လည်စမ်းသပ်ပါ။"
      : "Cloud database daily quota exceeded. Usage resets at midnight Pacific.";
  }

  if (
    lower.includes("permission-denied") ||
    lower.includes("missing or insufficient permissions")
  ) {
    return lang === "my"
      ? "Cloud သိမ်းဆည်းခွင့် မရရှိပါ (Permission Denied) — အကောင့်ထွက်ပြီး Google ဖြင့် ပြန်ဝင်ကြည့်ပါ သို့မဟုတ် စစ်ဆေးပြီးသား Record ဖြစ်နေနိုင်ပါသည်။"
      : "Cloud permission denied. Please sign out and sign in with Google again, or check whether the claim is already locked as Reviewed.";
  }

  if (
    lower.includes("unauthenticated") ||
    lower.includes("auth") ||
    lower.includes("token")
  ) {
    return lang === "my"
      ? "Google Login သက်တမ်းကုန်နေပါသည်။ ညာဘက်အပေါ်မှ Sign Out လုပ်ပြီး ပြန်ဝင်ပေးပါ။"
      : "Google sign-in session expired. Please sign out and sign in again.";
  }

  if (
    lower.includes("offline") ||
    lower.includes("unavailable") ||
    lower.includes("network") ||
    lower.includes("failed to get") ||
    lower.includes("timeout")
  ) {
    return lang === "my"
      ? "Cloud Database နှင့် ချိတ်ဆက်၍မရပါ (Offline/Network)။ အင်တာနက်လိုင်း စစ်ဆေးပြီး ထပ်မံနှိပ်ကြည့်ပါ။"
      : "Unable to reach Cloud database (offline or network error). Check your connection and try again.";
  }

  const shortDetail = detail.length > 140 ? `${detail.slice(0, 140)}...` : detail;
  return lang === "my"
    ? `Cloud သို့ သိမ်းဆည်း၍မရပါ (${shortDetail || "Unknown error"})။ ထပ်မံကြိုးစားပါ။`
    : `Could not save claim to cloud (${shortDetail || "Unknown error"}). Please try again.`;
}

export async function testConnection(): Promise<void> {
  if (!auth.currentUser?.emailVerified) return;
  try {
    await getDocFromServer(doc(db, "priceConfigs", "default"));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes("the client is offline")
    ) {
      console.error("Please check your Firebase configuration.");
    }
  }
}

