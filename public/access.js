export async function passkey(api, action, start) {
  const { options } = start ?? (await api("auth/start", "POST", { action }));
  const login = action === "login";
  const publicKey = login
    ? PublicKeyCredential.parseRequestOptionsFromJSON(options)
    : PublicKeyCredential.parseCreationOptionsFromJSON(options);
  const credential = await navigator.credentials[login ? "get" : "create"]({
    publicKey,
  });
  return api("auth/finish", "POST", {
    action,
    challenge: options.challenge,
    response: credential.toJSON(),
  });
}
