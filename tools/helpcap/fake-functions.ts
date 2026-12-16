// The screenshot fixture never invokes a callable against a backend.
export const getFunctions = () => ({});
export const httpsCallable = () => async () => { throw new Error('Cloud Functions are unavailable in the help fixture'); };
