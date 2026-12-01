export function getBackendVersion(): string {
  return process.env.npm_package_version || "0.1.0";
}

export function hasGeminiApiKey(): boolean {
  const key = process.env.GEMINI_API_KEY;
  return typeof key === "string" && key.trim().length > 0 && key !== "MY_GEMINI_API_KEY";
}

export function getRuntimeEnvSummary() {
  return {
    nodeEnv: process.env.NODE_ENV || "development",
    geminiConfigured: hasGeminiApiKey(),
    appUrlConfigured:
      typeof process.env.APP_URL === "string" &&
      process.env.APP_URL.trim().length > 0 &&
      process.env.APP_URL !== "MY_APP_URL",
  };
}
