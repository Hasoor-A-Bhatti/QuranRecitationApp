#!/usr/bin/env python3
"""Read-only S3/R2 bucket inspector using pure Python AWS SigV4 (reads credentials from .env.local)."""

from __future__ import annotations

import datetime
import hashlib
import hmac
import os
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load_env_local() -> dict[str, str]:
    env: dict[str, str] = {}
    env_file = ROOT / ".env.local"
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            env[k.strip()] = v.strip()
    return env


def sign(key: bytes, msg: str) -> bytes:
    return hmac.new(key, msg.encode("utf-8"), hashlib.sha256).digest()


def list_objects_v2(
    endpoint: str,
    region: str,
    bucket: str,
    access_key: str,
    secret_key: str,
    continuation_token: str | None = None,
    prefix: str | None = None,
    delimiter: str | None = None,
) -> tuple[list[tuple[str, int]], list[str], str | None]:
    parsed = urllib.parse.urlparse(endpoint)
    host = parsed.netloc
    canonical_uri = f"/{bucket}"

    params = [("list-type", "2"), ("max-keys", "1000")]
    if continuation_token:
        params.append(("continuation-token", continuation_token))
    if prefix:
        params.append(("prefix", prefix))
    if delimiter:
        params.append(("delimiter", delimiter))
    params.sort()
    canonical_qs = "&".join(
        f"{urllib.parse.quote(k, safe='')}={urllib.parse.quote(v, safe='')}"
        for k, v in params
    )

    now = datetime.datetime.now(datetime.timezone.utc)
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = now.strftime("%Y%m%d")

    payload_hash = hashlib.sha256(b"").hexdigest()
    canonical_headers = (
        f"host:{host}\n"
        f"x-amz-content-sha256:{payload_hash}\n"
        f"x-amz-date:{amz_date}\n"
    )
    signed_headers = "host;x-amz-content-sha256;x-amz-date"
    canonical_request = "\n".join(
        ["GET", canonical_uri, canonical_qs, canonical_headers, signed_headers, payload_hash]
    )

    scope = f"{date_stamp}/{region}/s3/aws4_request"
    string_to_sign = "\n".join(
        [
            "AWS4-HMAC-SHA256",
            amz_date,
            scope,
            hashlib.sha256(canonical_request.encode("utf-8")).hexdigest(),
        ]
    )

    k_date = sign(("AWS4" + secret_key).encode("utf-8"), date_stamp)
    k_region = sign(k_date, region)
    k_service = sign(k_region, "s3")
    k_signing = sign(k_service, "aws4_request")
    signature = hmac.new(k_signing, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()

    auth_header = (
        f"AWS4-HMAC-SHA256 Credential={access_key}/{scope}, "
        f"SignedHeaders={signed_headers}, Signature={signature}"
    )

    url = f"{endpoint.rstrip('/')}{canonical_uri}?{canonical_qs}"
    req = urllib.request.Request(
        url,
        headers={
            "Host": host,
            "x-amz-date": amz_date,
            "x-amz-content-sha256": payload_hash,
            "Authorization": auth_header,
            "User-Agent": "QiraahR2Inspector/1.0",
        },
    )

    with urllib.request.urlopen(req, timeout=30) as resp:
        xml_bytes = resp.read()

    root = ET.fromstring(xml_bytes)
    ns = ""
    if root.tag.startswith("{"):
        ns = root.tag.split("}")[0] + "}"

    items: list[tuple[str, int]] = []
    for contents in root.findall(f"{ns}Contents"):
        key_el = contents.find(f"{ns}Key")
        size_el = contents.find(f"{ns}Size")
        if key_el is not None and key_el.text:
            items.append((key_el.text, int(size_el.text or "0") if size_el is not None else 0))

    prefixes: list[str] = []
    for cp in root.findall(f"{ns}CommonPrefixes"):
        p_el = cp.find(f"{ns}Prefix")
        if p_el is not None and p_el.text:
            prefixes.append(p_el.text)

    is_truncated = root.findtext(f"{ns}IsTruncated") == "true"
    next_token = root.findtext(f"{ns}NextContinuationToken") if is_truncated else None
    return items, prefixes, next_token


def get_object_bytes(
    endpoint: str,
    region: str,
    bucket: str,
    access_key: str,
    secret_key: str,
    key: str,
    byte_range: str | None = None,
) -> tuple[bytes, dict[str, str]]:
    parsed = urllib.parse.urlparse(endpoint)
    host = parsed.netloc
    quoted_key = "/".join(urllib.parse.quote(seg, safe="") for seg in key.split("/"))
    canonical_uri = f"/{bucket}/{quoted_key}"
    canonical_qs = ""

    now = datetime.datetime.now(datetime.timezone.utc)
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = now.strftime("%Y%m%d")

    payload_hash = hashlib.sha256(b"").hexdigest()
    headers_to_sign = {
        "host": host,
        "x-amz-content-sha256": payload_hash,
        "x-amz-date": amz_date,
    }
    if byte_range:
        headers_to_sign["range"] = byte_range

    sorted_keys = sorted(headers_to_sign.keys())
    canonical_headers = "".join(f"{k}:{headers_to_sign[k]}\n" for k in sorted_keys)
    signed_headers = ";".join(sorted_keys)
    canonical_request = "\n".join(
        ["GET", canonical_uri, canonical_qs, canonical_headers, signed_headers, payload_hash]
    )

    scope = f"{date_stamp}/{region}/s3/aws4_request"
    string_to_sign = "\n".join(
        [
            "AWS4-HMAC-SHA256",
            amz_date,
            scope,
            hashlib.sha256(canonical_request.encode("utf-8")).hexdigest(),
        ]
    )

    k_date = sign(("AWS4" + secret_key).encode("utf-8"), date_stamp)
    k_region = sign(k_date, region)
    k_service = sign(k_region, "s3")
    k_signing = sign(k_service, "aws4_request")
    signature = hmac.new(k_signing, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()

    auth_header = (
        f"AWS4-HMAC-SHA256 Credential={access_key}/{scope}, "
        f"SignedHeaders={signed_headers}, Signature={signature}"
    )

    req_headers = {
        "Host": host,
        "x-amz-date": amz_date,
        "x-amz-content-sha256": payload_hash,
        "Authorization": auth_header,
        "User-Agent": "QiraahR2Inspector/1.0",
    }
    if byte_range:
        req_headers["Range"] = byte_range

    url = f"{endpoint.rstrip('/')}{canonical_uri}"
    req = urllib.request.Request(url, headers=req_headers)
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read(), dict(resp.headers)


def parse_id3v2(data: bytes) -> dict[str, str]:
    tags: dict[str, str] = {}
    if len(data) < 10 or data[:3] != b"ID3":
        return tags
    ver_major = data[3]
    size = (
        ((data[6] & 0x7F) << 21)
        | ((data[7] & 0x7F) << 14)
        | ((data[8] & 0x7F) << 7)
        | (data[9] & 0x7F)
    )
    end = min(len(data), 10 + size)
    pos = 10
    while pos + 10 <= end:
        frame_id = data[pos : pos + 4].decode("latin-1", errors="ignore")
        if not frame_id.strip("\x00") or not all(c.isalnum() for c in frame_id):
            break
        if ver_major == 4:
            fsize = (
                ((data[pos + 4] & 0x7F) << 21)
                | ((data[pos + 5] & 0x7F) << 14)
                | ((data[pos + 6] & 0x7F) << 7)
                | (data[pos + 7] & 0x7F)
            )
        else:
            fsize = int.from_bytes(data[pos + 4 : pos + 8], "big")
        pos += 10
        if fsize <= 0 or pos + fsize > end:
            break
        raw = data[pos : pos + fsize]
        pos += fsize
        if frame_id.startswith("T") and fsize > 1:
            enc = raw[0]
            body = raw[1:]
            try:
                if enc == 0:
                    val = body.decode("latin-1", errors="replace")
                elif enc in (1, 2):
                    val = body.decode("utf-16", errors="replace")
                else:
                    val = body.decode("utf-8", errors="replace")
            except Exception:
                val = repr(body[:60])
            tags[frame_id] = val.strip("\x00 ").replace("\x00", " / ")[:120]
        elif frame_id == "COMM" and fsize > 4:
            enc = raw[0]
            body = raw[4:]
            val = body.decode("utf-16" if enc in (1, 2) else "utf-8", errors="replace")
            tags[frame_id] = val.strip("\x00 ").replace("\x00", " / ")[:120]
    return tags


def list_all_prefixes(
    endpoint: str, region: str, bucket: str, access_key: str, secret_key: str, prefix: str
) -> tuple[list[tuple[str, int]], list[str]]:
    all_items: list[tuple[str, int]] = []
    all_prefixes: list[str] = []
    token: str | None = None
    while True:
        items, prefixes, token = list_objects_v2(
            endpoint, region, bucket, access_key, secret_key, token, prefix=prefix, delimiter="/"
        )
        all_items.extend(items)
        all_prefixes.extend(prefixes)
        if not token:
            break
    return all_items, all_prefixes


def list_all_objects(
    endpoint: str, region: str, bucket: str, access_key: str, secret_key: str, prefix: str
) -> list[tuple[str, int]]:
    all_items: list[tuple[str, int]] = []
    token: str | None = None
    while True:
        items, _, token = list_objects_v2(
            endpoint, region, bucket, access_key, secret_key, token, prefix=prefix
        )
        all_items.extend(items)
        if not token:
            break
    return all_items


def inspect_books(
    endpoint: str, region: str, bucket: str, access_key: str, secret_key: str
) -> None:
    import statistics

    # 1. Check all top-level dirs under quran/
    q_items, q_prefixes = list_all_prefixes(endpoint, region, bucket, access_key, secret_key, "quran/")
    print(f"=== quran/ ({len(q_prefixes)} folders, {len(q_items)} direct files) ===", flush=True)
    for p in q_prefixes:
        print(f"  {p}")

    # 2. Check all top-level dirs under audio/ and audio/books/
    a_items, a_prefixes = list_all_prefixes(endpoint, region, bucket, access_key, secret_key, "audio/")
    print(f"\n=== audio/ ({len(a_prefixes)} folders, {len(a_items)} direct files) ===", flush=True)
    for p in a_prefixes:
        print(f"  [DIR] {p}")
    for k, sz in a_items:
        print(f"  [FILE] {k} ({sz / 1e6:.2f} MB)")

    ab_items, ab_prefixes = list_all_prefixes(endpoint, region, bucket, access_key, secret_key, "audio/books/")
    print(f"\n=== audio/books/ ({len(ab_prefixes)} folders, {len(ab_items)} direct files) ===", flush=True)
    for p in ab_prefixes:
        print(f"  [DIR] {p}")
    for k, sz in ab_items:
        print(f"  [FILE] {k} ({sz / 1e6:.2f} MB)")

    # 3. Inspect every UUID folder under audio/books/quran/
    bq_items, bq_prefixes = list_all_prefixes(
        endpoint, region, bucket, access_key, secret_key, "audio/books/quran/"
    )
    print(f"\n=== audio/books/quran/ ({len(bq_prefixes)} folders, {len(bq_items)} direct files) ===", flush=True)
    for k, sz in bq_items:
        print(f"  [FILE] {k} ({sz / 1024:.1f} KB)")

    for uuid_prefix in bq_prefixes:
        objs = list_all_objects(endpoint, region, bucket, access_key, secret_key, uuid_prefix)
        total_bytes = sum(sz for _, sz in objs)
        sizes = [sz for _, sz in objs]
        exts = Counter(Path(k).suffix.lower() or "(none)" for k, _ in objs)

        by_chapter: dict[str, list[tuple[str, int]]] = {}
        other_files: list[tuple[str, int]] = []
        for k, sz in objs:
            rel = k[len(uuid_prefix):]
            parts = rel.split("/")
            if len(parts) == 2 and parts[0].isdigit():
                by_chapter.setdefault(parts[0], []).append((parts[1], sz))
            else:
                other_files.append((rel, sz))

        chapters_sorted = sorted(by_chapter.keys())
        expected_chapters = {f"{i:03d}" for i in range(1, 115)}
        missing_chapters = sorted(expected_chapters - set(chapters_sorted))

        print(f"\n--- {uuid_prefix} ---", flush=True)
        print(f"  Total files   : {len(objs):,} | Total size: {total_bytes / (1024**3):.3f} GiB ({total_bytes / 1e6:.1f} MB)")
        print(f"  Extensions    : {dict(exts)}")
        if sizes:
            print(
                f"  File sizes    : min={min(sizes)/1024:.1f} KB, "
                f"median={statistics.median(sizes)/1024:.1f} KB, "
                f"avg={statistics.mean(sizes)/1024:.1f} KB, "
                f"max={max(sizes)/1e6:.2f} MB"
            )
        print(f"  Chapters      : {len(chapters_sorted)} ({chapters_sorted[0] if chapters_sorted else '-'}..{chapters_sorted[-1] if chapters_sorted else '-'}) | Missing: {missing_chapters or 'None'}")

        for ch in ("001", "002", "009", "036", "114"):
            ch_files = sorted(by_chapter.get(ch, []))
            if ch_files:
                first_f = f"{ch_files[0][0]} ({ch_files[0][1]/1024:.1f}KB)"
                second_f = f"{ch_files[1][0]} ({ch_files[1][1]/1024:.1f}KB)" if len(ch_files) > 1 else "-"
                last_f = f"{ch_files[-1][0]} ({ch_files[-1][1]/1024:.1f}KB)"
                print(f"    Ch {ch}: {len(ch_files):3d} files | first={first_f}, second={second_f}, last={last_f}")
            else:
                print(f"    Ch {ch}: MISSING")

        if other_files:
            print(f"  Other/non-chapter files ({len(other_files)}): {other_files[:10]}")

        # Inspect headers & ID3 tags on 001/001.mp3 and 001/002.mp3
        for sample_rel in ("001/001.mp3", "001/002.mp3", "002/001.mp3"):
            sample_key = uuid_prefix + sample_rel
            if any(k == sample_key for k, _ in objs):
                try:
                    head_bytes, hdrs = get_object_bytes(
                        endpoint, region, bucket, access_key, secret_key, sample_key, "bytes=0-32767"
                    )
                    id3 = parse_id3v2(head_bytes)
                    ct = hdrs.get("Content-Type", "?")
                    cr = hdrs.get("Content-Range", "?")
                    custom_meta = {k: v for k, v in hdrs.items() if k.lower().startswith("x-amz-meta-")}
                    print(f"  Sample {sample_rel}: Content-Type={ct}, Range={cr}, x-amz-meta={custom_meta}, ID3={id3}")
                except Exception as e:
                    print(f"  Sample {sample_rel}: fetch failed ({e})")
                break


def main() -> None:
    import sys

    env = load_env_local()
    endpoint = env.get("R2_ENDPOINT") or os.environ["R2_ENDPOINT"]
    region = env.get("R2_REGION") or os.environ.get("R2_REGION", "auto")
    bucket = env.get("R2_BUCKET") or os.environ["R2_BUCKET"]
    access_key = env.get("R2_ACCESS_KEY_ID") or os.environ["R2_ACCESS_KEY_ID"]
    secret_key = env.get("R2_SECRET_ACCESS_KEY") or os.environ["R2_SECRET_ACCESS_KEY"]

    if "--books" in sys.argv:
        inspect_books(endpoint, region, bucket, access_key, secret_key)
        return

    if "--sample" in sys.argv:
        out_dir = Path("/tmp/r2_samples")
        out_dir.mkdir(parents=True, exist_ok=True)
        samples = [
            ("653be96845094c3aa384a16b7bbebcd6", "114/002.mp3"),
            ("c50f9ce3c5c34a17824e07423bb3d14b", "001/002.mp3"),
            ("cb364d0da29040ba8691d79abce077af", "001/002.mp3"),
            ("e2552ca1970d4903b1b37ff555fc671c", "001/002.mp3"),
        ]
        for uuid, rel in samples:
            key = f"audio/books/quran/{uuid}/{rel}"
            data, _ = get_object_bytes(endpoint, region, bucket, access_key, secret_key, key)
            dest = out_dir / f"{uuid[:8]}_{rel.replace('/', '_')}"
            dest.write_bytes(data)
            print(f"Saved {dest} ({len(data):,} bytes)", flush=True)

        # Also check which 4 files are missing in cb364d0da29040ba8691d79abce077af compared to c50f9ce3...
        ref = {
            k.split("c50f9ce3c5c34a17824e07423bb3d14b/", 1)[1]
            for k, _ in list_all_objects(
                endpoint, region, bucket, access_key, secret_key, "audio/books/quran/c50f9ce3c5c34a17824e07423bb3d14b/"
            )
        }
        cb = {
            k.split("cb364d0da29040ba8691d79abce077af/", 1)[1]
            for k, _ in list_all_objects(
                endpoint, region, bucket, access_key, secret_key, "audio/books/quran/cb364d0da29040ba8691d79abce077af/"
            )
        }
        print("Missing in cb364d0d vs c50f9ce3:", sorted(ref - cb))
        print("Extra in cb364d0d vs c50f9ce3:", sorted(cb - ref))
        return

    if "--check-commentary" in sys.argv:
        out_dir = Path("/tmp/r2_samples")
        out_dir.mkdir(parents=True, exist_ok=True)

        # Check top-level root again completely with pagination
        root_items, root_prefixes = list_all_prefixes(endpoint, region, bucket, access_key, secret_key, "")
        print(f"Root prefixes ({len(root_prefixes)}): {root_prefixes}")
        print(f"Root files ({len(root_items)}): {root_items[:10]}")

        for label, uuid in [
            ("e255_urdu", "e2552ca1970d4903b1b37ff555fc671c"),
            ("cb36_en", "cb364d0da29040ba8691d79abce077af"),
            ("653b_comm", "653be96845094c3aa384a16b7bbebcd6"),
        ]:
            objs = list_all_objects(endpoint, region, bucket, access_key, secret_key, f"audio/books/quran/{uuid}/")
            top10 = sorted(objs, key=lambda x: x[1], reverse=True)[:10]
            print(f"\nTop 10 largest files in {label} ({uuid}):")
            for k, sz in top10:
                print(f"  {k.split(uuid + '/', 1)[1]} : {sz/1e6:.2f} MB")

        # Download short slices / small files to hear if commentary is present in Urdu or 653be968
        checks = [
            ("e255_001_007.mp3", "audio/books/quran/e2552ca1970d4903b1b37ff555fc671c/001/007.mp3", None),
            ("e255_002_002.mp3", "audio/books/quran/e2552ca1970d4903b1b37ff555fc671c/002/002.mp3", None),
            ("e255_002_003.mp3", "audio/books/quran/e2552ca1970d4903b1b37ff555fc671c/002/003.mp3", None),
            ("cb36_036_001_head.mp3", "audio/books/quran/cb364d0da29040ba8691d79abce077af/036/001.mp3", "bytes=0-180000"),
            ("653b_001_002_head.mp3", "audio/books/quran/653be96845094c3aa384a16b7bbebcd6/001/002.mp3", "bytes=0-220000"),
        ]
        for fname, key, rng in checks:
            data, _ = get_object_bytes(endpoint, region, bucket, access_key, secret_key, key, rng)
            dest = out_dir / fname
            dest.write_bytes(data)
            print(f"Saved {dest} ({len(data):,} bytes)")
        return

    prefix = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith("--") else None
    mode_all = "--all" in sys.argv
    mode_tree = "--tree" in sys.argv

    if mode_tree:
        def walk(pfx: str | None, depth: int = 0) -> None:
            items, prefixes, next_tok = list_objects_v2(
                endpoint, region, bucket, access_key, secret_key, prefix=pfx, delimiter="/"
            )
            indent = "  " * depth
            if items:
                total_sz = sum(s for _, s in items)
                print(
                    f"{indent}files: {len(items)}{'+' if next_tok else ''} "
                    f"(page size {total_sz / 1e6:.1f} MB) | "
                    f"first={items[0][0]!r}, last={items[-1][0]!r}",
                    flush=True,
                )
            for p in prefixes:
                print(f"{indent}[DIR] {p}", flush=True)
                if depth < 3:
                    walk(p, depth + 1)

        walk(prefix, 0)
        return

    if not mode_all:
        # Fast top-level listing using delimiter='/'
        items, prefixes, next_tok = list_objects_v2(
            endpoint, region, bucket, access_key, secret_key, prefix=prefix, delimiter="/"
        )
        print(f"Bucket: {bucket} | prefix={prefix!r} | truncated={bool(next_tok)}", flush=True)
        print(f"Folders ({len(prefixes)}):")
        for p in prefixes[:60]:
            print(f"  [DIR] {p}")
        print(f"\nDirect files ({len(items)}):")
        for k, sz in items[:30]:
            print(f"  {k}  ({sz / 1024:.1f} KB)")
        return

    all_items: list[tuple[str, int]] = []
    token: str | None = None
    pages = 0
    while True:
        page_items, _, token = list_objects_v2(
            endpoint, region, bucket, access_key, secret_key, token, prefix=prefix
        )
        all_items.extend(page_items)
        pages += 1
        print(f"Fetched page {pages} ({len(all_items):,} objects so far)...", flush=True)
        if not token or pages >= 20:
            break

    total_bytes = sum(sz for _, sz in all_items)
    print(f"\nBucket: {bucket} | prefix={prefix!r} ({pages} pages, truncated={bool(token)})")
    print(f"Objects listed: {len(all_items):,}")
    print(f"Total size: {total_bytes / (1024**3):.3f} GiB ({total_bytes / 1e6:.1f} MB)")

    top_dirs = Counter(k.split("/")[0] if "/" in k else "(root)" for k, _ in all_items)
    exts = Counter(Path(k).suffix.lower() or "(none)" for k, _ in all_items)
    print("Top-level folders:", dict(top_dirs.most_common(20)))
    print("File extensions:", dict(exts.most_common(15)))

    print("\nFirst 15 objects:")
    for k, sz in all_items[:15]:
        print(f"  {k}  ({sz / 1024:.1f} KB)")

    if len(all_items) > 20:
        print("\nLast 10 objects:")
        for k, sz in all_items[-10:]:
            print(f"  {k}  ({sz / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
