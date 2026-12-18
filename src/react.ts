"use client";
import { useEffect } from "react";
import { mountConsent, type Options } from "./index.js";

export function ConsentUI(props: Options) {
  const { policyVersion, locale, vendors, privacyUrl, storageKey, onChange } =
    props;
  useEffect(() => {
    const instance = mountConsent({
      policyVersion,
      locale,
      vendors,
      privacyUrl,
      storageKey,
      onChange,
    });
    return instance.destroy;
  }, [policyVersion, locale, vendors, privacyUrl, storageKey, onChange]);
  return null;
}
