import Script from "next/script";

type Props = { project: string; src?: string; nonce?: string };

/** Mount once in the root layout. Keep optional tags disabled until consent. */
export default function ConsentUI({
  project,
  src = "https://consentui-beta.loiu92.workers.dev/consent.js",
  nonce,
}: Props) {
  if (!project) throw new Error("ConsentUI project is required");
  return (
    <Script
      id="consentui"
      strategy="afterInteractive"
      src={src}
      nonce={nonce}
      data-project={project}
      data-consentui-loader=""
    />
  );
}
