const SECRET_KEY = "bingo.identity_secret";

export function getIdentitySecret() {
  return localStorage.getItem(SECRET_KEY) ?? "";
}

export function setIdentitySecret(secret: string): void {
  if (!secret) return;
  localStorage.setItem(SECRET_KEY, secret);
}

export function clearIdentitySecret(): void {
  localStorage.removeItem(SECRET_KEY);
}

export function consumeTransferSecret(): void {
  const url = new URL(window.location.href);
  const incoming = url.searchParams.get("identity_secret");
  if (!incoming) return;

  setIdentitySecret(incoming);
  url.searchParams.delete("identity_secret");
  history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
}

export function buildTransferUrl(): string {
  const secret = getIdentitySecret();
  if (!secret) return "";
  const url = new URL(window.location.href);
  url.searchParams.set("identity_secret", secret);
  return url.toString();
}
