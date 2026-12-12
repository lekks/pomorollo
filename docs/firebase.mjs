import { firebaseConfig } from "./firebase-config.mjs";

export async function firebaseBackend(emulated) {
  if (!emulated && !firebaseConfig) throw new Error("Missing Firebase configuration");
  const sdk = "https://www.gstatic.com/firebasejs/13.5.0/";
  const [core, auth, db] = await Promise.all([
    import(sdk + "firebase-app.js"),
    import(sdk + "firebase-auth.js"),
    import(sdk + "firebase-firestore.js")
  ]);
  const app = core.initializeApp(emulated ? {
    projectId: "demo-pomorollo", apiKey: "demo-key", authDomain: "demo-pomorollo.firebaseapp.com"
  } : firebaseConfig);
  const session = auth.getAuth(app);
  session.languageCode = "ru";
  const store = db.getFirestore(app);
  if (emulated) {
    auth.connectAuthEmulator(session, "http://127.0.0.1:9099", { disableWarnings: true });
    db.connectFirestoreEmulator(store, "127.0.0.1", 8085);
  }
  const collection = uid => db.collection(store, "users", uid, "records");
  return {
    signIn: () => auth.signInWithPopup(session, new auth.GoogleAuthProvider()),
    login: (email, password) => auth.signInWithEmailAndPassword(session, email, password),
    register: (email, password) => auth.createUserWithEmailAndPassword(session, email, password),
    reset: email => auth.sendPasswordResetEmail(session, email),
    link: password => auth.updatePassword(session.currentUser, password),
    signOut: () => auth.signOut(session),
    observeAccount(callback) {
      return auth.onAuthStateChanged(session, user => callback(user && {
        id: user.uid, email: user.email,
        hasPassword: user.providerData.some(provider => provider.providerId === "password")
      }));
    },
    subscribe(uid, receive, fail) {
      return db.onSnapshot(collection(uid), { includeMetadataChanges: true }, snapshot => {
        if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
        receive(Object.fromEntries(snapshot.docs.map(doc => [doc.id, doc.data()])));
      }, fail);
    },
    async write(uid, patch) {
      const entries = Object.entries(patch);
      for (let offset = 0; offset < entries.length; offset += 400) {
        const batch = db.writeBatch(store);
        for (const [key, value] of entries.slice(offset, offset + 400)) {
          const ref = db.doc(collection(uid), key);
          if (value === null) batch.delete(ref);
          else batch.set(ref, value);
        }
        await batch.commit();
      }
    }
  };
}
