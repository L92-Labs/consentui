import { parse } from "tldts";

export function trackerDomain(host) {
  const { domain, domainWithoutSuffix, isIcann, isPrivate } = parse(host, {
    allowPrivateDomains: true,
  });
  if (
    !isIcann ||
    isPrivate ||
    !domain ||
    domainWithoutSuffix.length > 40 ||
    /^(sk-|pk-|key-|token-|user-)/.test(domainWithoutSuffix)
  )
    return null;
  return domain;
}
