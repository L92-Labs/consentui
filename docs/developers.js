const $ = (id) => document.getElementById(id);
$("key").value = crypto.randomUUID();
$("sign").onclick = async () => {
  if ($("key").value.length < 32) {
    $("result").textContent = "Enter at least 32 characters.";
    return;
  }
  const encode = (s) => new TextEncoder().encode(s);
  const key = await crypto.subtle.importKey(
    "raw",
    encode($("key").value),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encode(timestamp + "." + $("body").value),
  );
  const hex = Array.from(new Uint8Array(signature), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  $("result").textContent =
    "X-ConsentUI-Timestamp: " +
    timestamp +
    "\nX-ConsentUI-Signature: sha256=" +
    hex;
};
