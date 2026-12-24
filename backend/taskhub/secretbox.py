"""Шифрование ключей сервисов: AES-256-GCM, ключ шифрования — TASKHUB_SECRET_KEY из окружения (base64, 32 байта).

Копия базы без окружения ключи не выдаёт. Номер записи входит в AAD: зашифрованный ключ одной записи нельзя
подложить другой. Без TASKHUB_SECRET_KEY ключи сервисов не принимаются."""
from __future__ import annotations

import base64
import os
import secrets

ENV = "TASKHUB_SECRET_KEY"


class SecretError(Exception):
    pass


def new_key() -> str:
    return base64.urlsafe_b64encode(secrets.token_bytes(32)).decode().rstrip("=")


def _key() -> bytes | None:
    raw = (os.environ.get(ENV) or "").strip()
    if not raw:
        return None
    try:
        k = base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4))
    except Exception:
        return None
    return k if len(k) == 32 else None


def available() -> bool:
    return _key() is not None


def _aad(record_id: int) -> bytes:
    return f"taskhub:service:{record_id}".encode()


def seal(record_id: int, text: str) -> bytes:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    k = _key()
    if k is None:
        raise SecretError("На этом Task Hub не задан ключ шифрования (TASKHUB_SECRET_KEY) — ключи сервисов хранить нельзя")
    nonce = secrets.token_bytes(12)
    return b"v1" + nonce + AESGCM(k).encrypt(nonce, text.encode("utf-8"), _aad(record_id))


def unseal(record_id: int, blob: bytes) -> str:
    from cryptography.exceptions import InvalidTag
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    k = _key()
    if k is None:
        raise SecretError("не задан ключ шифрования")
    if not blob or blob[:2] != b"v1" or len(blob) < 2 + 12 + 16:
        raise SecretError("ключ сервиса повреждён — введите заново")
    try:
        return AESGCM(k).decrypt(blob[2:14], blob[14:], _aad(record_id)).decode("utf-8")
    except InvalidTag:
        raise SecretError("ключ сервиса не расшифровывается (сменился ключ шифрования?) — введите заново") from None
