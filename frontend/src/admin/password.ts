// Look-alike characters (0 O 1 l I) left out so passwords can be read out or copied by hand.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";

/** Random password from the browser's CSPRNG. 14 characters of 56 symbols: about 81 bits. */
export function generatePassword(length = 14): string {
  const limit = 256 - (256 % ALPHABET.length); // reject bytes above this so every symbol is equally likely
  let out = "";
  while (out.length < length)
    for (const b of crypto.getRandomValues(new Uint8Array(length)))
      if (b < limit && out.length < length) out += ALPHABET[b % ALPHABET.length];
  return out;
}
