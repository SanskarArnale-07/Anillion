import json
import re
import time
import urllib.request
from pathlib import Path

ANILIST_URL = "https://graphql.anilist.co"

STOP_WORDS = {
    "the", "and", "of", "no", "a", "an", "to", "in", "on", "for", "with",
    "anime", "season", "part", "movie", "film", "ova", "ona", "story",
    "world", "chronicles", "adventures", "legend", "tower", "zero",
}

COLLOQUIAL_ALIASES = {
    "that time i got reincarnated as a slime": ["slime", "tensura"],
    "konosuba": ["konosuba"],
    "kono subarashii sekai ni shukufuku wo": ["konosuba"],
    "re zero starting life in another world": ["rezero"],
    "jujutsu kaisen": ["jjk"],
    "attack on titan": ["aot", "snk"],
    "shingeki no kyojin": ["aot", "snk"],
    "my hero academia": ["mha", "bnha"],
    "boku no hero academia": ["mha", "bnha"],
    "hunter x hunter": ["hxh"],
    "fullmetal alchemist": ["fma", "fmab"],
    "fullmetal alchemist brotherhood": ["fma", "fmab"],
    "bofuri": ["bofuri"],
    "serial experiments lain": ["lain"],
    "spice and wolf": ["holo"],
    "terror in resonance": ["resonance in terror"],
}

# Define prompts to generate automatically from AniList
PROMPT_CONFIGS = [
    {
        "id": "studio-kyoto-animation",
        "prompt": "Name an anime produced by Kyoto Animation",
        "type": "studio",
        "studio_id": 2,  # Kyoto Animation
    },
    {
        "id": "studio-ghibli",
        "prompt": "Name a Studio Ghibli film",
        "type": "studio",
        "studio_id": 21,  # Studio Ghibli
    },
    {
        "id": "studio-mappa",
        "prompt": "Name an anime produced by MAPPA",
        "type": "studio",
        "studio_id": 569,  # MAPPA
    },
    {
        "id": "studio-ufotable",
        "prompt": "Name an anime produced by ufotable",
        "type": "studio",
        "studio_id": 43,  # ufotable
    },
    {
        "id": "chars-one-piece",
        "prompt": "Name a character from One Piece",
        "type": "characters",
        "media_id": 21,  # One Piece
    },
    {
        "id": "chars-naruto",
        "prompt": "Name a character from Naruto",
        "type": "characters",
        "media_id": 20,  # Naruto
    },
    {
        "id": "chars-aot",
        "prompt": "Name a character from Attack on Titan",
        "type": "characters",
        "media_id": 16498,  # Shingeki no Kyojin
    },
    {
        "id": "chars-jjk",
        "prompt": "Name a character from Jujutsu Kaisen",
        "type": "characters",
        "media_id": 113415,  # Jujutsu Kaisen
    },
    {
        "id": "tag-time-travel",
        "prompt": "Name an anime featuring Time Travel",
        "type": "tag",
        "tag": "Time Manipulation",
    },
    {
        "id": "tag-isekai",
        "prompt": "Name an Isekai anime",
        "type": "tag",
        "tag": "Isekai",
    },
]


def post_graphql(query: str, variables: dict) -> dict:
    payload = json.dumps({"query": query, "variables": variables}).encode("utf-8")
    req = urllib.request.Request(
        ANILIST_URL,
        data=payload,
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": "AnimeTowerGameBuilder/1.0",
        },
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


def clean_alias(text: str) -> str:
    if not text:
        return ""
    text = text.lower().strip()
    text = re.sub(r"['’‘`]", "", text)
    text = re.sub(r"[^a-z0-9\s]", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def apply_colloquial_aliases(item: dict) -> None:
    keys = {clean_alias(item["canonical"]), *(item.get("aliases") or [])}
    extra = []
    for key, shorts in COLLOQUIAL_ALIASES.items():
        if any(key == k or key in k for k in keys if k):
            extra.extend(shorts)
    if extra:
        item["aliases"] = sorted({*(item.get("aliases") or []), *(clean_alias(a) for a in extra if clean_alias(a))})


def enrich_prompt_answers(items: list[dict], min_token_len: int) -> list[dict]:
    """Adds colloquial aliases and prompt-unique single-word fallback tokens."""
    per_item_tokens: list[set[str]] = []
    token_counts: dict[str, int] = {}

    for item in items:
        apply_colloquial_aliases(item)
        sources = [clean_alias(item["canonical"]), *(item.get("aliases") or [])]
        tokens = set()
        for src in sources:
            for word in src.split():
                if len(word) >= min_token_len and word not in STOP_WORDS and not word.isdigit():
                    tokens.add(word)
        per_item_tokens.append(tokens)
        for tok in tokens:
            token_counts[tok] = token_counts.get(tok, 0) + 1

    for item, tokens in zip(items, per_item_tokens):
        unique_tokens = {tok for tok in tokens if token_counts.get(tok, 0) == 1}
        if unique_tokens:
            item["aliases"] = sorted({*(item.get("aliases") or []), *unique_tokens})

    return items


def assign_ranks(items: list[dict]) -> list[dict]:
    """
    Sorts items by favourites descending and assigns E -> S rank tiers
    based on relative percentile within the prompt's valid answer pool.
    """
    items.sort(key=lambda x: x["favourites"], reverse=True)
    total = len(items)
    if total == 0:
        return []

    for idx, item in enumerate(items):
        pct = idx / total
        if pct < 0.08:
            item["rank"] = "E"
        elif pct < 0.22:
            item["rank"] = "D"
        elif pct < 0.42:
            item["rank"] = "C"
        elif pct < 0.65:
            item["rank"] = "B"
        elif pct < 0.85:
            item["rank"] = "A"
        else:
            item["rank"] = "S"
    return items


def fetch_studio_anime(studio_id: int) -> list[dict]:
    query = """
    query ($id: Int, $page: Int) {
      Studio(id: $id) {
        media(page: $page, perPage: 50, sort: FAVOURITES_DESC, isMain: true) {
          nodes {
            id
            format
            favourites
            title { romaji english }
            synonyms
          }
        }
      }
    }
    """
    data = post_graphql(query, {"id": studio_id, "page": 1})
    nodes = data["data"]["Studio"]["media"]["nodes"]
    results = []
    seen_canonicals = set()

    for node in nodes:
        if node.get("format") not in ("TV", "MOVIE", "OVA", "ONA"):
            continue
        canonical = node["title"]["english"] or node["title"]["romaji"]
        if not canonical or canonical in seen_canonicals:
            continue
        seen_canonicals.add(canonical)

        raw_aliases = [
            canonical,
            node["title"]["romaji"],
            node["title"]["english"],
            *(node.get("synonyms") or []),
        ]
        # Strip subtitle after colon for common short titles (e.g. "K-On!: Season 2" -> "k on")
        base_title = canonical.split(":")[0].strip()
        if len(base_title) >= 4:
            raw_aliases.append(base_title)

        aliases = sorted({clean_alias(a) for a in raw_aliases if clean_alias(a)})
        results.append(
            {
                "canonical": canonical,
                "aliases": aliases,
                "favourites": node.get("favourites") or 0,
            }
        )

    return assign_ranks(enrich_prompt_answers(results, min_token_len=4))


def fetch_media_characters(media_id: int) -> list[dict]:
    query = """
    query ($id: Int, $page: Int) {
      Media(id: $id) {
        characters(page: $page, perPage: 50, sort: FAVOURITES_DESC) {
          nodes {
            favourites
            name { full alternative }
          }
        }
      }
    }
    """
    results = []
    seen = set()

    for page in (1, 2):  # Top 100 characters
        data = post_graphql(query, {"id": media_id, "page": page})
        nodes = data["data"]["Media"]["characters"]["nodes"]
        if not nodes:
            break

        for node in nodes:
            full_name = (node["name"]["full"] or "").strip()
            if not full_name or full_name in seen:
                continue
            seen.add(full_name)

            raw_aliases = [full_name, *(node["name"].get("alternative") or [])]
            # Add individual name parts >= 4 chars (e.g. "Monkey D. Luffy" -> "luffy")
            for part in full_name.split():
                cleaned_part = clean_alias(part)
                if len(cleaned_part) >= 4:
                    raw_aliases.append(cleaned_part)

            aliases = sorted({clean_alias(a) for a in raw_aliases if clean_alias(a)})
            results.append(
                {
                    "canonical": full_name,
                    "aliases": aliases,
                    "favourites": node.get("favourites") or 0,
                }
            )
        time.sleep(0.7)  # Respect AniList rate limits (90 req/min)

    return assign_ranks(enrich_prompt_answers(results, min_token_len=3))


def fetch_tag_anime(tag: str) -> list[dict]:
    query = """
    query ($tag: String) {
      Page(page: 1, perPage: 50) {
        media(type: ANIME, tag: $tag, sort: FAVOURITES_DESC) {
          favourites
          title { romaji english }
          synonyms
        }
      }
    }
    """
    data = post_graphql(query, {"tag": tag})
    nodes = data["data"]["Page"]["media"]
    results = []
    seen = set()

    for node in nodes:
        canonical = node["title"]["english"] or node["title"]["romaji"]
        if not canonical or canonical in seen:
            continue
        seen.add(canonical)

        raw_aliases = [
            canonical,
            node["title"]["romaji"],
            node["title"]["english"],
            *(node.get("synonyms") or []),
        ]
        aliases = sorted({clean_alias(a) for a in raw_aliases if clean_alias(a)})
        results.append(
            {
                "canonical": canonical,
                "aliases": aliases,
                "favourites": node.get("favourites") or 0,
            }
        )

    return assign_ranks(enrich_prompt_answers(results, min_token_len=4))


def main():
    output_prompts = []
    for cfg in PROMPT_CONFIGS:
        print(f"Fetching: {cfg['prompt']}...")
        if cfg["type"] == "studio":
            answers = fetch_studio_anime(cfg["studio_id"])
        elif cfg["type"] == "characters":
            answers = fetch_media_characters(cfg["media_id"])
        elif cfg["type"] == "tag":
            answers = fetch_tag_anime(cfg["tag"])
        else:
            continue

        output_prompts.append(
            {
                "id": cfg["id"],
                "prompt": cfg["prompt"],
                "answers": answers,
            }
        )
        print(f"  -> Collected {len(answers)} valid answers.")
        time.sleep(0.8)

    out_path = Path(__file__).resolve().parent.parent / "data" / "prompts.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump({"prompts": output_prompts}, f, indent=2, ensure_ascii=False)

    print(f"\nSaved {len(output_prompts)} prompts to {out_path}")


if __name__ == "__main__":
    main()