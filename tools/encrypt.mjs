// words.json을 접속 코드로 잠가 words.enc를 만든다.
// 사용법: ACCESS_CODE=접속코드 node tools/encrypt.mjs <words.json 경로>
// words.json과 접속 코드는 저장소에 올리지 않는다.
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { webcrypto as crypto } from 'node:crypto';

const code = (process.env.ACCESS_CODE || '').toLowerCase().replace(/[^a-z0-9]/g, '');
if (code.length < 12 || !process.argv[2]) throw new Error('ACCESS_CODE(12자 이상)와 words.json 경로가 필요합니다.');
const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveKey']);
const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, gzipSync(readFileSync(process.argv[2]), { level: 9 })));
writeFileSync(new URL('../words.enc', import.meta.url), Buffer.concat([salt, iv, body]));
console.log('words.enc', 28 + body.length, 'bytes');
