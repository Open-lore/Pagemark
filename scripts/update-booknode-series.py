#!/usr/bin/env python3
"""Importe des métadonnées Booknode dans Grimmory."""

import argparse
from collections import Counter, defaultdict
from dataclasses import dataclass
from functools import lru_cache
from getpass import getpass
from html import escape, unescape
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import sys
from time import monotonic, sleep
import unicodedata
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class GrimmoryRequestError(OSError):
    def __init__(self, method, url, status):
        self.status = status
        message = f"Grimmory · {method} {url} · HTTP {status}."
        if status == 404:
            message += " Vérifie que --grimmory pointe vers l'adresse de base de l'instance."
        elif status in {301, 302, 303, 307, 308}:
            message += " Utilise l'adresse finale de Grimmory, généralement en HTTPS."
        super().__init__(message)


HTTP = build_opener(NoRedirect())
BOOKS = "/api/v1/books"
SERIES_FIELDS = ("seriesName", "seriesNumber", "seriesTotal")
BOOKNODE = "https://booknode.com"
BOOK_PATH = re.compile(r"/[^/]+_\d+")
NUMBER = r"\d+(?:[,.]\d+)?"
RANK = re.compile(rf"^#\s*({NUMBER})(?:\s+|$)(.*)$")
VOLUME = re.compile(
    rf"^(.*?)[,\s]+(?:tome|livre|volume|intégrale|saison)\s+({NUMBER})"
    r"(?=\s|[:–—-]|$)(?:\s*[:–—-]\s*(.+)|\s*)$",
    re.IGNORECASE,
)


class PageText(HTMLParser):
    blocks = set("article br dd div dl dt footer h1 h2 h3 h4 h5 h6 header li main p section tr".split())
    hidden = {"script", "style", "template"}

    def __init__(self):
        super().__init__()
        self.parts = []
        self.skip = None

    def handle_starttag(self, tag, attrs):
        if self.skip is None:
            if tag in self.hidden:
                self.skip = tag
            elif tag in self.blocks:
                self.parts.append("\n")
            elif tag in {"a", "img", "span"}:
                self.parts.append(" ")

    def handle_endtag(self, tag):
        if tag == self.skip:
            self.skip = None
        elif self.skip is None and tag in self.blocks:
            self.parts.append("\n")

    def handle_data(self, data):
        if self.skip is None:
            self.parts.append(re.sub(r"\s+", " ", data))


def title_key(title):
    decomposed = unicodedata.normalize("NFKD", title.casefold().replace("œ", "oe"))
    words = "".join(
        char if char.isalnum() else " "
        for char in decomposed
        if not unicodedata.combining(char)
    )
    return " ".join(words.split())


def title_variants(title, series):
    part = VOLUME.fullmatch(title)
    if part and title_key(part[1]) == title_key(series) and part[3]:
        return {title_key(title), title_key(part[3])}
    return {title_key(title)}


def parse_series(source, series_override):
    if re.search(r"<(?:!doctype|html|h1|h2)\b", source, re.I):
        parser = PageText()
        parser.feed(source)
        parser.close()
        source = "".join(parser.parts)

    lines = [" ".join(line.split()) for line in source.splitlines() if line.strip()]
    start = next((idx for idx, line in enumerate(lines) if title_key(line) == "la liste des tomes"), None)
    if start is None:
        raise ValueError("Section « La liste des tomes » introuvable.")

    series = series_override
    total = None
    for idx, line in enumerate(lines[:start]):
        heading = re.fullmatch(r"(.+?)\s+[-–—]\s+La série", line, re.I)
        if heading and series is None:
            series = heading[1]
        count = re.fullmatch(r"Nombre de tomes\s*:\s*(\d+)?", line, re.I)
        if count:
            value = count[1] or lines[idx + 1]
            if value.isdecimal() and int(value) > 0:
                total = int(value)
    if not series:
        raise ValueError("Nom de série introuvable. Indique-le avec --series-name.")

    volumes = {}
    for idx in range(start + 1, len(lines)):
        line = lines[idx]
        if title_key(line) == "activite recente":
            break
        match = RANK.fullmatch(line)
        if not match:
            continue
        rank = float(match[1].replace(",", "."))
        title = match[2].strip()
        if not title and idx + 1 < len(lines) and not RANK.fullmatch(lines[idx + 1]):
            title = lines[idx + 1]
        if not title:
            raise ValueError(f"Titre introuvable pour la ligne {line}.")
        part = VOLUME.fullmatch(title)
        number = float(part[2].replace(",", ".")) if part and title_key(part[1]) == title_key(series) else rank
        entry = (number, title)
        if rank in volumes and volumes[rank] != entry:
            raise ValueError(f"Plusieurs titres pour l'entrée #{rank:g}.")
        volumes[rank] = entry
    if not volumes:
        raise ValueError("Aucun tome numéroté trouvé dans la fiche.")
    if total is not None and len(volumes) != total:
        raise ValueError(f"Page incomplète ou format inattendu ({len(volumes)} tomes lus sur {total}).")
    return series, total, list(volumes.values())


def request_json(url, *, token=None, method="GET", body=None):
    headers = {"Accept": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if body is not None:
        headers["Content-Type"] = "application/json"
    data = json.dumps(body).encode("utf-8") if body is not None else None
    try:
        with HTTP.open(Request(url, data, headers, method=method), timeout=30) as response:
            payload = response.read()
    except HTTPError as error:
        error.close()
        raise GrimmoryRequestError(method, url, error.code) from error
    try:
        return json.loads(payload) if payload else None
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ValueError(f"Grimmory · {method} {url} · La réponse n'est pas du JSON.") from error


def booknode_url(page_url, path_pattern):
    url = urlsplit(page_url)
    if url.scheme == "https" and url.netloc in {"booknode.com", "www.booknode.com"}:
        path = url.path.rstrip("/")
        if re.fullmatch(path_pattern, path):
            return BOOKNODE + path
    return None


def fetch_booknode(page_url, path_pattern=r"/serie/[^/]+"):
    page_url = booknode_url(page_url, path_pattern)
    if page_url is None:
        raise ValueError("URL HTTPS de fiche Booknode invalide.")
    return fetch_booknode_html(page_url)


def fetch_booknode_html(page_url):
    request = Request(page_url, headers={"User-Agent": "Grimmory-Series-Script/1.0", "Accept": "text/html"})
    with HTTP.open(request, timeout=30) as response:
        return response.read().decode(response.headers.get_content_charset() or "utf-8")


def load_source(args):
    if args.page_file:
        return args.page_file.read_text(encoding="utf-8-sig")
    try:
        return fetch_booknode(args.booknode)
    except URLError as error:
        raise ValueError(f"Fiche Booknode inaccessible ({error}). Ouvre-la dans le navigateur "
                         "et utilise --page-file avec le HTML enregistré ou le texte de la fiche.") from error


def plan_updates(books, series, total, volumes):
    by_title = defaultdict(dict)
    for book in books:
        metadata = book.get("metadata") or {}
        if metadata.get("title"):
            for key in title_variants(metadata["title"], series):
                by_title[key][book["id"]] = book

    matches = []
    for number, title in volumes:
        candidates = {}
        for key in title_variants(title, series):
            candidates.update(by_title[key])
        matches.append((number, title, candidates))

    used = Counter(book_id for _, _, candidates in matches for book_id in candidates)
    updates = []
    for number, title, candidates in matches:
        label = f"{number:g} · {title}"
        if not candidates:
            print(f"Introuvable · {label}")
            continue
        if len(candidates) != 1 or any(used[book_id] > 1 for book_id in candidates):
            print(f"Ambigu · {label} · ID {', '.join(map(str, sorted(candidates)))}")
            continue
        book = next(iter(candidates.values()))
        metadata = book["metadata"]
        target = {"seriesName": series, "seriesNumber": number}
        if total is not None:
            target["seriesTotal"] = total
        changed = [field for field, value in target.items() if metadata.get(field) != value]
        if not changed:
            print(f"Déjà à jour · {label}")
            continue
        if metadata.get("allMetadataLocked") or any(metadata.get(field + "Locked") for field in changed):
            print(f"Verrouillé · {label}")
            continue
        before = " / ".join(str(metadata.get(field, "—")) for field in target)
        after = " / ".join(str(value) for value in target.values())
        print(f"À modifier · {label} · ID {book['id']} · {before} → {after}")
        updates.append((book, target))
    return updates


def read_local_series(directory, series_keys):
    sources = defaultdict(list)
    for path in sorted(directory.iterdir()):
        if not path.is_file() or path.suffix.lower() not in {".htm", ".html", ".txt"}:
            continue
        try:
            details = parse_series(path.read_text(encoding="utf-8-sig"), None)
        except (OSError, ValueError) as error:
            print(f"Fiche ignorée · {path.name} · {error}", file=sys.stderr)
            continue
        key = title_key(details[0])
        if key in series_keys:
            sources[key].append((path.name, details))
    return sources


def plan_all_updates(books, pages_dir):
    groups = defaultdict(list)
    for book in books:
        series_name = (book.get("metadata") or {}).get("seriesName")
        if series_name and (key := title_key(series_name)):
            groups[key].append(book)
    print(f"{len(groups)} série(s) dans Grimmory.")
    local_sources = read_local_series(pages_dir, groups) if pages_dir is not None else None
    updates = []
    skipped = 0
    for index, (key, members) in enumerate(sorted(groups.items())):
        name = members[0]["metadata"]["seriesName"]
        if local_sources is None:
            location = "https://booknode.com/serie/" + key.replace(" ", "-")
            try:
                details = parse_series(fetch_booknode(location), None)
                if title_key(details[0]) != key:
                    raise ValueError(f"la fiche trouvée concerne « {details[0]} »")
            except HTTPError as error:
                if error.code in {401, 403, 429} or error.code >= 500:
                    print(f"Booknode a interrompu la recherche (HTTP {error.code}). "
                          "Relance avec --pages-dir pour lire les fiches enregistrées.", file=sys.stderr)
                    return updates, skipped + len(groups) - index
                print(f"Fiche inaccessible · {name} · HTTP {error.code} · {location}")
                skipped += 1
                continue
            except (URLError, TimeoutError) as error:
                print(f"Connexion à Booknode interrompue ({error}). "
                      "Relance avec --pages-dir pour lire les fiches enregistrées.", file=sys.stderr)
                return updates, skipped + len(groups) - index
            except ValueError as error:
                print(f"Fiche ignorée · {name} · {error} · {location}")
                skipped += 1
                continue
        else:
            candidates = local_sources.get(key, [])
            if len(candidates) != 1:
                reason = "aucune fiche enregistrée" if not candidates else ", ".join(item[0] for item in candidates)
                print(f"Série ignorée · {name} · {reason}")
                skipped += 1
                continue
            location, details = candidates[0]
        series, total, volumes = details
        print(f"\n{series} · {len(volumes)} tome(s) lu(s) · {location}")
        updates.extend(plan_updates(members, series, total, volumes))
    return updates, skipped


class BookPage(PageText):
    def __init__(self):
        super().__init__()
        self.meta = {}
        self.structured = []
        self.script = None
        self.heading = None
        self.title = None
        self.back_cover = None

    def handle_starttag(self, tag, attrs):
        props = dict(attrs)
        if tag == "script" and props.get("type") == "application/ld+json" and self.skip is None:
            self.script = []
        if tag == "h1" and self.title is None and self.skip is None:
            self.heading = []
        if tag == "meta" and props.get("content"):
            key = props.get("property") or props.get("itemprop") or props.get("name")
            self.meta.setdefault(key, props["content"])
        if tag == "link" and props.get("rel") == "canonical":
            self.meta.setdefault("canonical", props.get("href"))
        if tag == "img" and props.get("src"):
            label = title_key(props.get("alt") or props.get("title") or "")
            if re.search(r"\b(?:4eme|4e|quatrieme) de couv(?:erture)?\b", label):
                self.back_cover = self.back_cover or cover_url(props["src"])
        super().handle_starttag(tag, attrs)

    def handle_data(self, data):
        if self.script is not None:
            self.script.append(data)
        if self.heading is not None and self.skip is None:
            self.heading.append(data)
        super().handle_data(data)

    def handle_endtag(self, tag):
        if tag == "script" and self.script is not None:
            try:
                self.structured.append(json.loads("".join(self.script)))
            except json.JSONDecodeError:
                pass
            self.script = None
        if tag == "h1" and self.heading is not None:
            self.title = " ".join(" ".join(self.heading).split())
            self.heading = None
        super().handle_endtag(tag)


def book_nodes(value):
    if isinstance(value, list):
        for item in value:
            yield from book_nodes(item)
    elif isinstance(value, dict):
        types = value.get("@type", [])
        if isinstance(types, str):
            types = [types]
        if isinstance(types, list) and any(kind in ("Book", "Audiobook") for kind in types):
            yield value
        yield from book_nodes(value.get("@graph"))


def isbn_keys(*values):
    keys = set()
    for value in values:
        if not isinstance(value, str):
            continue
        isbn = re.sub(r"[\s-]", "", value).upper()
        if re.fullmatch(r"\d{9}[\dX]", isbn):
            checksum = sum((10 - idx) * (10 if char == "X" else int(char)) for idx, char in enumerate(isbn))
            if checksum % 11:
                continue
            isbn = "978" + isbn[:9]
            check = sum(int(char) * (1 if idx % 2 == 0 else 3) for idx, char in enumerate(isbn))
            isbn += str(-check % 10)
        if (re.fullmatch(r"97[89]\d{10}", isbn)
                and sum(int(char) * (1 if idx % 2 == 0 else 3) for idx, char in enumerate(isbn)) % 10 == 0):
            keys.add(isbn)
    return keys


def cover_url(value):
    if isinstance(value, list):
        value = next(iter(value), None)
    if isinstance(value, dict):
        value = value.get("contentUrl") or value.get("url")
    if isinstance(value, str):
        url = urlsplit(urljoin(BOOKNODE, value))
        if (url.scheme == "https"
                and re.fullmatch(r"(?:cdn\d*\.|www\.)?booknode\.com", url.netloc)
                and url.path.startswith("/book_cover/")):
            return url.geturl()
    return None


@dataclass(frozen=True)
class BooknodeBook:
    title: str
    isbns: set
    authors: set
    fields: dict


def parse_book(source, source_url=None):
    page = BookPage()
    page.feed(source)
    page.close()
    nodes = list(book_nodes(page.structured))
    data = next((node for node in nodes if title_key(str(node.get("name", ""))) == title_key(page.title or "")),
                nodes[0] if len(nodes) == 1 else {})
    canonical = next((url for candidate in (source_url, page.meta.get("canonical"), page.meta.get("og:url"))
                      if (url := booknode_url(candidate or "", BOOK_PATH))), None)
    title = page.title or data.get("name")
    if not canonical or not isinstance(title, str) or not title_key(title):
        raise ValueError("fiche de livre Booknode non reconnue")

    lines = [" ".join(line.split()) for line in "".join(page.parts).splitlines() if line.strip()]
    author_data = data.get("author") or []
    if not isinstance(author_data, list):
        author_data = [author_data]
    authors = set()
    for author in author_data:
        name = author.get("name") if isinstance(author, dict) else author
        if isinstance(name, str) and title_key(name):
            authors.add(title_key(name))
    if not authors:
        for index, line in enumerate(lines):
            if title_key(line) not in {"auteur", "auteurs"}:
                continue
            for name in lines[index + 1:index + 6]:
                if (title_key(name) in {"serie", "themes", "tropes", "resume", "acheter neuf", "acheter d occasion"}
                        or name.startswith("Description ajoutée")):
                    break
                authors.add(title_key(re.sub(r"\s+\([^)]+\)$", "", name)))
            break
    summary = None
    for index, line in enumerate(lines):
        if title_key(line) == "resume" and any(item.startswith("Description ajoutée")
                                              for item in lines[max(0, index - 6):index]):
            paragraphs = []
            for item in lines[index + 1:]:
                if (title_key(item) in {"afficher en entier", "extrait", "commentaires", "voir les extraits"}
                        or re.match(r"(Description|Extrait|Commentaire) ajouté", item)):
                    break
                paragraphs.append(item)
            summary = "\n\n".join(paragraphs)
            break
    summary = summary or data.get("description") or page.meta.get("description")

    result = {}
    back_cover = page.back_cover or cover_url(data.get("backCover"))
    if back_cover:
        result["backCoverUrl"] = back_cover
    if isinstance(summary, str) and summary.strip():
        if re.search(r"</?(?:p|br|div|em|i|b|strong)\b", summary, re.I):
            text = PageText()
            text.feed(summary)
            text.close()
            summary = "".join(text.parts)
        description = "<br>".join(escape(line) for line in unescape(summary).strip().splitlines())
        link = back_cover or canonical + "/covers"
        label = "Quatrième de couverture sur Booknode" if back_cover else "Galerie des couvertures sur Booknode"
        result["description"] = (
            f'{description}<p><a href="{escape(link, quote=True)}">{label}</a></p>'
        )
    rating = data.get("aggregateRating")
    rating = rating if isinstance(rating, dict) else {}
    value = rating.get("ratingValue") or page.meta.get("ratingValue")
    scale = rating.get("bestRating") or page.meta.get("bestRating") or 5
    try:
        score = float(str(value).replace(",", "."))
        maximum = float(str(scale).replace(",", "."))
        if 0 <= score <= maximum <= 100 and maximum > 0:
            result["rating"] = round(score * 5 / maximum, 2)
    except ValueError:
        pass
    count = rating.get("reviewCount") or page.meta.get("reviewCount")
    if count is None:
        for line in lines:
            match = re.search(r"\b[\d ]+\s+notes?\s*\|\s*([\d ]+)\s+commentaires?\b", line, re.I)
            if match:
                count = match[1]
                break
    count = re.sub(r"\s", "", str(count))
    if re.fullmatch(r"[0-9]{1,9}", count):
        result["reviewCount"] = int(count)
    image = cover_url(data.get("image")) or cover_url(page.meta.get("og:image"))
    if image:
        result["thumbnailUrl"] = image
    return BooknodeBook(title, isbn_keys(data.get("isbn"), page.meta.get("isbn"), page.meta.get("book:isbn")),
                        authors, result)


def load_book_locations(args):
    if args.book_pages_dir is not None:
        locations = [path for path in sorted(args.book_pages_dir.iterdir())
                     if path.is_file() and path.suffix.lower() in {".htm", ".html"}]
        if not locations:
            raise ValueError(f"Aucune fiche HTML dans « {args.book_pages_dir.resolve()} ».")
        return locations

    path = args.book_urls_file
    try:
        lines = path.read_text(encoding="utf-8-sig").splitlines()
    except FileNotFoundError as error:
        raise ValueError(f"Fichier d’URL introuvable : « {path.resolve()} ». "
                         "Crée-le avec une URL de fiche de livre Booknode par ligne.") from error
    locations = list(dict.fromkeys(line.strip() for line in lines if line.strip() and not line.lstrip().startswith("#")))
    if not locations:
        raise ValueError(f"Aucune URL de fiche Booknode dans « {path.resolve()} ».")
    return locations


def plan_book_updates(books, args, locations):
    by_title = defaultdict(dict)
    by_isbn = defaultdict(dict)
    for book in books:
        metadata = book.get("metadata") or {}
        if metadata.get("title"):
            for key in title_variants(metadata["title"], metadata.get("seriesName") or ""):
                by_title[key][book["id"]] = book
        for isbn in isbn_keys(metadata.get("isbn10"), metadata.get("isbn13")):
            by_isbn[isbn][book["id"]] = book

    matched = defaultdict(list)
    skipped = 0
    for index, location in enumerate(locations):
        try:
            if isinstance(location, Path):
                entry = parse_book(location.read_text(encoding="utf-8-sig"))
            else:
                entry = parse_book(fetch_booknode(location, BOOK_PATH), location)
        except HTTPError as error:
            print(f"Fiche inaccessible · {location} · HTTP {error.code}", file=sys.stderr)
            if error.code in {401, 403, 429} or error.code >= 500:
                print("Utilise --book-pages-dir pour importer les fiches enregistrées.", file=sys.stderr)
                skipped += len(locations) - index
                break
            skipped += 1
            continue
        except (OSError, ValueError) as error:
            print(f"Fiche ignorée · {location} · {error}", file=sys.stderr)
            skipped += 1
            continue

        title, isbns = entry.title, entry.isbns
        candidates = {key: book for isbn in isbns for key, book in by_isbn[isbn].items()}
        if not candidates:
            part = VOLUME.fullmatch(title)
            keys = title_variants(title, part[1] if part else "")
            for key in keys:
                for book_id, book in by_title[key].items():
                    metadata = book["metadata"]
                    local_isbns = isbn_keys(metadata.get("isbn10"), metadata.get("isbn13"))
                    if not isbns or not local_isbns:
                        candidates[book_id] = book
        if len(candidates) != 1:
            print(f"{'Ambigu' if candidates else 'Introuvable'} · {title} · {location}")
            skipped += 1
            continue
        book = next(iter(candidates.values()))
        matched[book["id"]].append((book, entry))

    updates = []
    for book_id, entries in matched.items():
        if len(entries) != 1:
            print(f"Ambigu · plusieurs fiches pour le livre Grimmory {book_id}")
            skipped += len(entries)
            continue
        book, entry = entries[0]
        if planned := plan_book_update(book, entry, args.covers):
            updates.append(planned)
    return updates, skipped


def plan_book_update(book, entry, covers):
    metadata = book["metadata"]
    if metadata.get("allMetadataLocked"):
        print(f"Verrouillé · {entry.title}")
        return None
    fields = dict(entry.fields)
    if "description" in fields and "backCoverUrl" not in fields and not metadata.get("backCoverUrl"):
        previous_page = BookPage()
        previous_page.feed(metadata.get("description") or "")
        previous_page.close()
        if previous_page.back_cover:
            fields["backCoverUrl"] = previous_page.back_cover
    audiobook = (book.get("primaryFile") or {}).get("bookType") == "AUDIOBOOK"
    cover_lock = "audiobookCoverLocked" if audiobook else "coverLocked"
    if not covers or metadata.get(cover_lock):
        fields.pop("thumbnailUrl", None)
    fields = {field: value for field, value in fields.items()
              if metadata.get(field) != value and not metadata.get(field + "Locked")}
    if not fields:
        print(f"Aucun champ à modifier · {entry.title}")
        return None
    changes = " / ".join(f"{key} = {str(value)[:100]}" for key, value in fields.items())
    print(f"À modifier · {entry.title} · ID {book['id']} · {changes}")
    return book, fields


def search_url(term):
    return BOOKNODE + "/search?" + urlencode({"q": term})


def book_search_title(title):
    part = VOLUME.fullmatch(title)
    return part[3] if part and part[3] else title


class BookSearchLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = {}
        self.url = None
        self.label = []

    def handle_starttag(self, tag, attrs):
        props = dict(attrs)
        if tag == "a":
            href = props.get("href") or ""
            self.url = booknode_url(urljoin(BOOKNODE, href), BOOK_PATH)
            self.label = [props.get("title") or "", props.get("aria-label") or ""]
        elif tag == "img" and self.url:
            self.label.append(props.get("alt") or "")

    def handle_data(self, data):
        if self.url:
            self.label.append(data)

    def handle_endtag(self, tag):
        if tag == "a" and self.url:
            key = self.url.rsplit("_", 1)[-1]
            _, labels = self.links.setdefault(key, (self.url, set()))
            labels.add(title_key(" ".join(self.label)))
            labels.update(title_key(label) for label in self.label)
            self.url = None


def search_candidates(source, title_keys):
    links = BookSearchLinks()
    links.feed(source)
    links.close()
    # Prefer links that name the book. Artwork and unrelated site links can also appear on the page.
    candidates = list(links.links.values())
    if len(candidates) <= 8:
        return [url for url, _ in candidates]
    preferred = [url for url, labels in candidates if any(key in label for key in title_keys for label in labels)]
    if not preferred or len(preferred) > 8:
        raise ValueError("trop de fiches possibles")
    return preferred


def find_booknode_book(metadata, fetch):
    title = metadata["title"]
    title_keys = title_variants(title, metadata.get("seriesName") or "")
    title_keys.add(title_key(book_search_title(title)))
    title_keys.discard("")
    local_isbns = isbn_keys(metadata.get("isbn10"), metadata.get("isbn13"))
    local_authors = {title_key(name) for name in (metadata.get("authors") or []) if name.strip()}
    queries = [*sorted(local_isbns), book_search_title(title)]
    for query in dict.fromkeys(queries):
        isbn_matches = []
        title_matches = []
        for location in search_candidates(fetch(search_url(query)), title_keys):
            try:
                entry = parse_book(fetch(location), location)
            except HTTPError as error:
                if error.code == 404:
                    continue
                raise
            except ValueError:
                continue
            if local_isbns & entry.isbns:
                isbn_matches.append(entry)
            elif (not local_isbns or not entry.isbns) and local_authors & entry.authors:
                keys = {title_key(entry.title), title_key(book_search_title(entry.title))}
                if keys & title_keys:
                    title_matches.append(entry)
        matches = isbn_matches or (title_matches if query == queries[-1] else [])
        if len(matches) > 1:
            raise ValueError("plusieurs fiches correspondent")
        if matches:
            return matches[0]
    return None


def plan_library_import(books, covers):
    last_request = None

    @lru_cache(maxsize=40)
    def fetch(url):
        nonlocal last_request
        if last_request is not None:
            sleep(max(0, 1 - (monotonic() - last_request)))
        last_request = monotonic()
        return fetch_booknode_html(url)

    updates = []
    skipped = 0
    print(f"{len(books)} livre(s) Grimmory à rechercher.")
    for index, book in enumerate(books):
        metadata = book["metadata"]
        title = metadata["title"]
        if metadata.get("allMetadataLocked"):
            print(f"Verrouillé · {title}")
            continue
        try:
            entry = find_booknode_book(metadata, fetch)
        except HTTPError as error:
            print(f"Recherche Booknode interrompue (HTTP {error.code}) · {title}. "
                  "Utilise --export-searches pour ouvrir les recherches dans ton navigateur.", file=sys.stderr)
            skipped += len(books) - index
            break
        except (URLError, TimeoutError) as error:
            print(f"Connexion à Booknode interrompue · {error}.", file=sys.stderr)
            skipped += len(books) - index
            break
        except ValueError as error:
            print(f"Recherche ignorée · {title} · {error}")
            skipped += 1
            continue
        if entry is None:
            print(f"Introuvable · {title}")
            skipped += 1
            continue
        if planned := plan_book_update(book, entry, covers):
            updates.append(planned)
    return updates, skipped


def export_searches(books, path):
    with path.open("x", encoding="utf-8") as file:
        file.write('<!doctype html><html lang="fr"><meta charset="UTF-8">'
                   '<title>Recherches Booknode</title><h1>Recherches Booknode</h1><ul>\n')
        for book in books:
            metadata = book["metadata"]
            title = metadata["title"]
            authors = ", ".join(metadata.get("authors") or [])
            isbns = sorted(isbn_keys(metadata.get("isbn10"), metadata.get("isbn13")))
            title_link = escape(search_url(book_search_title(title)), quote=True)
            isbn_link = (f' · <a href="{escape(search_url(isbns[0]), quote=True)}">ISBN</a>' if isbns else "")
            credit = f" — {escape(authors)}" if authors else ""
            file.write(f'<li><a href="{title_link}">{escape(title)}</a>{credit}{isbn_link}</li>\n')
        file.write("</ul></html>\n")
    print(f"{len(books)} recherche(s) exportée(s) · {path.resolve()}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("booknode", nargs="?", help="URL de la série Booknode")
    source.add_argument("--page-file", type=Path, help="Fiche Booknode enregistrée en HTML ou texte UTF-8")
    source.add_argument("--all-series", action="store_true", help="Traiter les séries existantes dans Grimmory.")
    source.add_argument("--from-library", action="store_true", help="Chercher sur Booknode les livres déjà dans Grimmory.")
    source.add_argument("--book-pages-dir", type=Path, help="Dossier de fiches de livres Booknode enregistrées en HTML.")
    source.add_argument("--book-urls-file", type=Path, help="Fichier UTF-8 avec une URL de fiche de livre par ligne.")
    parser.add_argument("--pages-dir", type=Path, help="Avec --all-series, lire les fiches de ce dossier hors ligne.")
    parser.add_argument("--covers", action="store_true", help="Importer aussi les couvertures principales des livres.")
    parser.add_argument("--series-name", help="Nom Booknode si l'en-tête manque dans le texte copié")
    parser.add_argument("--grimmory", required=True, help="URL de base de l'instance Grimmory")
    parser.add_argument("--username", help="Compte local Grimmory. Mot de passe demandé si GRIMMORY_PASSWORD est absent.")
    parser.add_argument("--library-id", type=int, help="Limiter la recherche à cette bibliothèque.")
    parser.add_argument("--limit", type=int, help="Avec --from-library, limiter le nombre de livres à traiter.")
    parser.add_argument("--export-searches", type=Path, help="Avec --from-library, créer une page HTML de liens de recherche.")
    parser.add_argument("--apply", action="store_true", help="Demander confirmation avant d'écrire.")
    parser.add_argument("--yes", action="store_true", help="Avec --apply, écrire sans confirmation interactive.")
    args = parser.parse_args()

    book_import = args.from_library or args.book_pages_dir is not None or args.book_urls_file is not None
    if args.book_pages_dir is not None and not args.book_pages_dir.is_dir():
        parser.error("--book-pages-dir requiert un dossier existant.")
    if args.covers and not book_import:
        parser.error("--covers requiert --from-library, --book-pages-dir ou --book-urls-file.")
    if args.limit is not None and (not args.from_library or args.limit < 1):
        parser.error("--limit requiert --from-library et un nombre positif.")
    if args.export_searches is not None and (not args.from_library or args.apply):
        parser.error("--export-searches requiert --from-library et s'utilise sans --apply.")
    if args.pages_dir is not None and (not args.all_series or not args.pages_dir.is_dir()):
        parser.error("--pages-dir requiert --all-series et un dossier existant.")
    if (args.all_series or book_import) and args.series_name:
        parser.error("--series-name est réservé au traitement d'une seule fiche.")
    if args.yes and not args.apply:
        parser.error("--yes requiert --apply.")

    base = args.grimmory.rstrip("/")
    url = urlsplit(base)
    if url.scheme not in {"http", "https"} or not url.hostname or url.username or url.query or url.fragment:
        parser.error("--grimmory doit être une URL HTTP(S) de base sans identifiants.")

    if book_import and not args.from_library:
        book_locations = load_book_locations(args)
    elif not args.all_series and not args.from_library:
        series, total, volumes = parse_series(load_source(args), args.series_name)
        print(f"{series} · {len(volumes)} tome(s) lu(s)")
    token = os.environ.get("GRIMMORY_TOKEN")
    if not token:
        if not args.username:
            parser.error("Indique --username ou fournis un jeton via GRIMMORY_TOKEN.")
        password = os.environ.get("GRIMMORY_PASSWORD")
        if password is None:
            password = getpass("Mot de passe Grimmory : ")
        login = request_json(base + "/api/v1/auth/login", method="POST",
                             body={"username": args.username, "password": password})
        token = login["accessToken"]
    list_query = "?stripForListView=false"
    if book_import and args.export_searches is None:
        list_query += "&withDescription=true"
    books = request_json(base + BOOKS + list_query, token=token)
    if not isinstance(books, list):
        raise ValueError("Réponse inattendue de l'API Grimmory.")
    if args.library_id is not None:
        books = [book for book in books if book.get("libraryId") == args.library_id]

    incomplete = False
    if args.from_library:
        books = [book for book in books if ((book.get("metadata") or {}).get("title") or "").strip()]
        books.sort(key=lambda book: book["id"])
        if args.limit is not None:
            books = books[:args.limit]
        if args.export_searches is not None:
            export_searches(books, args.export_searches)
            return 0
        updates, skipped = plan_library_import(books, args.covers)
        incomplete = skipped > 0
        if skipped:
            print(f"{skipped} livre(s) sans import.")
    elif book_import:
        updates, skipped = plan_book_updates(books, args, book_locations)
        incomplete = skipped > 0
        if skipped:
            print(f"{skipped} fiche(s) sans import.")
    elif args.all_series:
        updates, skipped = plan_all_updates(books, args.pages_dir)
        incomplete = skipped > 0
        if skipped:
            print(f"{skipped} série(s) sans fiche exploitable.")
    else:
        updates = plan_updates(books, series, total, volumes)
    print(f"{len(updates)} modification(s) proposée(s).")
    if not updates or not args.apply:
        return int(incomplete)
    if not args.yes and input("Écrire ces modifications dans Grimmory ? Tape oui pour confirmer : ").strip().lower() != "oui":
        return int(incomplete)

    failures = 0
    for book, target in updates:
        endpoint = base + BOOKS + f"/{book['id']}"
        cover = target.get("thumbnailUrl")
        fields = {key: value for key, value in target.items() if key != "thumbnailUrl"}
        audiobook = (book.get("primaryFile") or {}).get("bookType") == "AUDIOBOOK"
        cover_field = "audiobookCover" if audiobook else "cover"
        tracked = ("title", "isbn10", "isbn13", *fields) if book_import else ("title", *SERIES_FIELDS)
        lock_fields = tuple(fields) if book_import else SERIES_FIELDS
        if cover:
            tracked += (cover_field + "UpdatedOn",)
            lock_fields += (cover_field,)
        locks = ("allMetadataLocked", *(field + "Locked" for field in lock_fields))
        try:
            details_url = endpoint + "?withDescription=true" if book_import else endpoint
            current_book = request_json(details_url, token=token)
            current = current_book.get("metadata") or {}
            previous = book["metadata"]
            if (any(current.get(field) != previous.get(field) for field in tracked)
                    or (cover and (current_book.get("primaryFile") or {}).get("bookType")
                        != (book.get("primaryFile") or {}).get("bookType"))
                    or any(bool(current.get(field)) != bool(previous.get(field)) for field in locks)):
                raise ValueError("les métadonnées ont changé depuis l'aperçu")
            if fields:
                updated = request_json(endpoint + "/metadata?replaceMode=REPLACE_WHEN_PROVIDED",
                                       token=token, method="PUT", body={"metadata": fields})
                if any(updated.get(field) != value for field, value in fields.items()):
                    raise ValueError("les valeurs renvoyées par Grimmory diffèrent de celles demandées")
                print(f"Métadonnées mises à jour · ID {book['id']} · {current['title']}")
            if cover:
                cover_endpoint = "audiobook-cover" if audiobook else "cover"
                request_json(endpoint + f"/metadata/{cover_endpoint}/from-url",
                             token=token, method="POST", body={"url": cover})
                print(f"Couverture mise à jour · ID {book['id']} · {current['title']}")
        except (URLError, OSError, ValueError) as error:
            print(f"Échec · ID {book['id']} · {error}", file=sys.stderr)
            failures += 1
            if isinstance(error, GrimmoryRequestError) and error.status in {401, 403}:
                break
    return int(bool(failures) or incomplete)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (URLError, OSError, ValueError, KeyError) as error:
        sys.exit(f"Erreur : {error}")
