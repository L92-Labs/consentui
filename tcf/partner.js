import { TCString } from "@iabtcf/core";

// Read-only, consent-only integration. This code never creates a CMP, writes
// storage or forwards a string. Each service needs its own explicit mapping.
export function watchVendor({
  vendorId,
  purposes,
  specialFeatures = [],
  onChange,
}) {
  const valid = (a, max) =>
    Array.isArray(a) &&
    a.every((n) => Number.isInteger(n) && n >= 1 && n <= max);
  if (
    !valid([vendorId], 65535) ||
    !valid(purposes, 11) ||
    !purposes.length ||
    !valid(specialFeatures, 2) ||
    typeof onChange !== "function"
  )
    throw Error("Supply one GVL vendor and explicit consent purposes.");
  const required = [...purposes],
    features = [...specialFeatures];
  let closed = false,
    listener,
    previous;
  const api = window.__tcfapi;
  function decide(allowed) {
    if (previous === allowed) return;
    previous = allowed;
    onChange(allowed);
  }
  function remove() {
    if (listener === undefined) return;
    const id = listener;
    listener = undefined;
    try {
      api("removeEventListener", 2, () => {}, id);
    } catch {}
  }
  function allows(data) {
    if (
      !data ||
      data.cmpStatus !== "loaded" ||
      data.gdprApplies !== true ||
      !["tcloaded", "useractioncomplete"].includes(data.eventStatus) ||
      data.isServiceSpecific !== true ||
      data.tcfPolicyVersion !== 5 ||
      data.vendor?.consents?.[vendorId] !== true ||
      typeof data.tcString !== "string" ||
      data.tcString.length > 65536
    )
      return false;
    const tc = TCString.decode(data.tcString);
    return (
      tc.version === 2 &&
      tc.policyVersion === 5 &&
      tc.isServiceSpecific &&
      tc.cmpId === data.cmpId &&
      tc.cmpId > 1 &&
      tc.vendorsDisclosed.has(vendorId) &&
      tc.vendorConsents.has(vendorId) &&
      required.every(
        (p) =>
          data.purpose?.consents?.[p] === true &&
          tc.purposeConsents.has(p) &&
          [undefined, 1].includes(
            tc.publisherRestrictions.getRestrictionType(vendorId, p),
          ) &&
          [undefined, 1].includes(
            data.publisher?.restrictions?.[p]?.[vendorId],
          ),
      ) &&
      features.every(
        (f) =>
          data.specialFeatureOptins?.[f] === true &&
          tc.specialFeatureOptins.has(f),
      )
    );
  }
  decide(false);
  if (typeof api === "function")
    try {
      api("addEventListener", 2, (data, success) => {
        if (Number.isInteger(data?.listenerId)) listener = data.listenerId;
        if (closed) {
          remove();
          return;
        }
        let ok = false;
        try {
          ok = success === true && allows(data);
        } catch {}
        decide(ok);
      });
    } catch {
      closed = true;
      remove();
      decide(false);
    }
  return () => {
    closed = true;
    remove();
    decide(false);
  };
}
