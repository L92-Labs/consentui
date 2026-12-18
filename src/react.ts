"use client";
import { useEffect } from "react";
import { mountConsent, type Options } from "./index.js";

export function ConsentUI(props: Options) {
  const {
    onChange,
    onDecision,
    policyVersion,
    privacyUrl,
    vendors,
    locale,
    storageKey,
    expiresInDays,
    position,
    theme,
  } = props;
  // Inline arrays and message objects with the same values must not restart providers.
  const purposes = JSON.stringify(props.purposes);
  const messages = JSON.stringify(props.messages);
  useEffect(() => {
    const instance = mountConsent({
      onChange,
      onDecision,
      policyVersion,
      privacyUrl,
      vendors,
      locale,
      storageKey,
      expiresInDays,
      position,
      theme,
      purposes: purposes && JSON.parse(purposes),
      messages: messages && JSON.parse(messages),
    });
    return instance.destroy;
  }, [
    onChange,
    onDecision,
    policyVersion,
    privacyUrl,
    vendors,
    locale,
    storageKey,
    expiresInDays,
    position,
    theme,
    purposes,
    messages,
  ]);
  return null;
}
