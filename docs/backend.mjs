// Backend contract: signIn(), signOut(), observeAccount(callback),
// login(email, password), register(email, password), reset(email), link(password),
// subscribe(uid, onRecords, onError) -> unsubscribe, write(uid, patch).
// Keys identify records. A null value deletes a record. Writes are idempotent.
export const emulated = ["localhost", "127.0.0.1"].includes(location.hostname)
  && new URLSearchParams(location.search).has("emulator");

export async function connect() {
  const { firebaseBackend } = await import("./firebase.mjs");
  return firebaseBackend(emulated);
}
