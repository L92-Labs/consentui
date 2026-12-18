"use client";
import { useEffect } from "react";
import { mountConsent, type Options } from "./index.js";

export function ConsentUI(props: Options) {
  const { onChange, onDecision, ...config } = props;
  // Keep every serializable guard in sync without restarting for inline arrays.
  const settings = JSON.stringify(config);
  useEffect(() => {
    const instance = mountConsent({
      ...JSON.parse(settings),
      onChange,
      onDecision,
    });
    return instance.destroy;
  }, [onChange, onDecision, settings]);
  return null;
}
