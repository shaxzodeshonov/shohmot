// Prints a new VAPID key pair for push notifications (src/webpush.js).
// Put both in Vercel → Project → Settings → Environment Variables, then
// redeploy. Make them once: a new pair cuts off every device subscribed with
// the old one, until it opens Shohmot again.
import { createRequire } from 'node:module';

const { makeKeys } = createRequire(import.meta.url)('../src/webpush.js');
const { publicKey, privateKey } = makeKeys();
console.log(`VAPID_PUBLIC_KEY=${publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${privateKey}`);
