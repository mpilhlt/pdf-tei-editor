"""
Password hashing for user accounts.

Clients send the plain text password to `/api/v1/auth/login` over HTTPS. The server stores a salted
scrypt hash of the password's SHA-256 hex digest in the `passwd_hash` field of `users.json`:

    scrypt$<n>$<r>$<p>$<salt (base64)>$<hash (base64)>

A stored value that is not in this format (for example a bare SHA-256 hex digest) never verifies.
"""

import base64
import hashlib
import hmac
import secrets

SCHEME = "scrypt"
SCRYPT_N = 2 ** 14
SCRYPT_R = 8
SCRYPT_P = 1
SALT_BYTES = 16
KEY_BYTES = 32


def _sha256_hex(password: str) -> str:
    """Return the SHA-256 hex digest of a password, which scrypt hashes."""
    return hashlib.sha256(password.encode("utf-8")).hexdigest()


def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def _scrypt(prehash: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    return hashlib.scrypt(prehash.encode("ascii"), salt=salt, n=n, r=r, p=p, maxmem=128 * n * r * p + 1024 * 1024, dklen=KEY_BYTES)


def _encode(prehash: str) -> str:
    """Hash a SHA-256 pre-hash with scrypt and a new random salt."""
    salt = secrets.token_bytes(SALT_BYTES)
    key = _scrypt(prehash, salt, SCRYPT_N, SCRYPT_R, SCRYPT_P)
    return f"{SCHEME}${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${_b64(salt)}${_b64(key)}"


def hash_password(password: str) -> str:
    """
    Hash a plain text password for storage.

    Args:
        password: Plain text password

    Returns:
        Encoded scrypt hash (see module docstring)
    """
    return _encode(_sha256_hex(password))


def verify_password(password: str, stored: str) -> bool:
    """
    Check a plain text password against a stored hash.

    Args:
        password: Plain text password sent by the client
        stored: The user's `passwd_hash`

    Returns:
        True if the password matches
    """
    if not password or not stored:
        return False
    prehash = _sha256_hex(password)
    parts = stored.split("$")
    if len(parts) != 6 or parts[0] != SCHEME:
        return False
    try:
        n, r, p = int(parts[1]), int(parts[2]), int(parts[3])
        salt = base64.b64decode(parts[4])
        expected = base64.b64decode(parts[5])
    except ValueError:
        return False
    return hmac.compare_digest(_scrypt(prehash, salt, n, r, p), expected)
