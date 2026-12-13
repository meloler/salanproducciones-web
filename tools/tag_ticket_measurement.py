#!/usr/bin/env python3
"""Mark existing ticket links from feeds/structured offers, without changing their hrefs."""
import argparse
import html
import json
from html.parser import HTMLParser
from pathlib import Path
import re
from urllib.parse import parse_qsl, urlsplit

ROOT = Path(__file__).resolve().parents[1]
LOCALES = [('', 'conciertos', 'proximos-conciertos', 'conciertos.json'), ('en', 'concerts', 'upcoming-concerts', 'concerts.en.json'), ('de', 'konzerte', 'kommende-konzerte', 'concerts.de.json')]
HOSTS = set('tickety.es www.tickety.es venta.tickety.es tomaticket.es www.tomaticket.es tureservaonline.es www.tureservaonline.es auditorioalfredokraus.es www.auditorioalfredokraus.es ticketandroll.com www.ticketandroll.com aclamclub.cat www.aclamclub.cat culturalanzarote.sacatuentrada.es'.split())
SCRIPT = '<script src="/assets/js/ticket-measurement.js?v=20261213" defer></script>'
COOKIE = re.compile(r'<script\b[^>]*\bsrc="/assets/js/cookies\.js[^\"]*"[^>]*></script>')
ANNOTATION = re.compile(r' data-salan-(?:ticket|date|artist|city|location)="[^"]*"')
VOID = set('area base br col embed hr img input link meta param source track wbr'.split())


def key(raw):
    u = urlsplit(raw or '')
    if u.scheme != 'https' or u.hostname not in HOSTS or u.username or u.password or u.port:
        return None
    return (u.hostname.removeprefix('www.'), u.path.rstrip('/'), tuple(sorted((k, v) for k, v in parse_qsl(u.query, keep_blank_values=True) if not k.startswith('utm_'))))


class Scan(HTMLParser):
    def __init__(self, source):
        super().__init__(convert_charrefs=False)
        self.stack, self.anchors, self.schema, self.lines = [], [], [], [0]
        self.lines += [m.end() for m in re.finditer('\n', source)]
        self.feed(source)

    def handle_starttag(self, name, attrs):
        attrs = dict(attrs)
        if name == 'a' and attrs.get('href'):
            line, col = self.getpos()
            self.anchors.append((self.lines[line - 1] + col, self.get_starttag_text(), attrs, [item[1] for item in self.stack]))
        if name not in VOID: self.stack.append((name, attrs))

    def handle_startendtag(self, name, attrs):
        self.handle_starttag(name, attrs)
        if name not in VOID: self.handle_endtag(name)

    def handle_endtag(self, name):
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == name:
                del self.stack[i:]
                break

    def handle_data(self, text):
        if self.stack and self.stack[-1] == ('script', {'type': 'application/ld+json'}):
            raw = json.loads(text)
            self.schema.extend(raw if isinstance(raw, list) else raw.get('@graph', [raw]))


def offer_for(path, concert_id):
    scan = Scan(path.read_text())
    found = []
    for ev in scan.schema:
        offer = ev.get('offers')
        if not isinstance(offer, dict) or not offer.get('availability', '').endswith('/InStock') or not key(offer.get('url')):
            continue
        start = ev.get('startDate', '')[:10]
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', start): continue
        act = ev.get('performer', {})
        artist = (act if isinstance(act, dict) else (act or [{}])[0]).get('name') or ev['name']
        city = ev.get('location', {}).get('address', {}).get('addressLocality', '')
        found.append((key(offer['url']), (concert_id, start, artist, city)))
    if len(found) > 1: raise ValueError(f'Ambiguous offer in {path}')
    return found[0] if found else (None, None)


def annotate(path, offers, mode, check):
    src = path.read_text()
    if not COOKIE.search(src): raise ValueError(f'No consent script: {path}')
    scan = Scan(src)
    results, changes = [], []
    for pos, original, attr, parents in scan.anchors:
        identity = attr.get('data-analytics-event-id') or next((p['data-event-id'] for p in reversed(parents) if p.get('data-event-id')), '')
        k = key(attr['href'])
        entry = offers.get((identity, k)) if mode in ('home_card', 'agenda_card') else offers.get(k)
        where = mode
        classes = set(' '.join(a.get('class', '') or '' for a in [attr, *parents]).split())
        if 'tour-sticky' in classes or 'sticky-ticket-bar' in classes or attr.get('id') == 'tour-sticky-buy': where = 'sticky'
        elif mode == 'event_page' and 'final-box' in classes: where = 'event_final'
        new = ANNOTATION.sub('', original)
        if entry:
            results.append(entry[0])
            new = new[:-1] + ''.join(f' data-salan-{k}="{html.escape(v, quote=True)}"' for k, v in zip(('ticket', 'date', 'artist', 'city', 'location'), (*entry, where))) + '>'
        if new != original: changes.append((pos, original, new))
    out = src
    for pos, original, new in reversed(changes): out = out[:pos] + new + out[pos + len(original):]
    if SCRIPT not in src: out = COOKIE.sub(lambda m: SCRIPT + '\n' + m[0], out, count=1)
    if out != src:
        if check: raise ValueError(f'Out of date: {path.relative_to(ROOT)}')
        path.write_text(out)
    return results


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--check', action='store_true')
    args = ap.parse_args()
    total, pages = 0, 0
    for locale, section, agenda, feed in LOCALES:
        base = ROOT / locale
        direct, routes = {}, {}
        for row in json.loads((ROOT / feed).read_text()):
            if row.get('status') != 'upcoming' or not row.get('linkInfo'): continue
            page = ROOT / row['linkInfo'].strip('/') / 'index.html'
            if not page.is_file(): raise ValueError(page)
            if page.parent.parent.name != '2027': continue  # initial rollout: verify new inventory before expanding
            slug = page.parent.name
            k, val = offer_for(page, slug)
            if k:
                routes[page] = ({k: val}, 'event_page')
                k_card = key(row.get('linkBuy'))
                if k_card: direct[(slug, k_card)] = val
            elif slug == 'andrew-collins-trio-gira-espana-2027':
                tour = {}
                for child in sorted(page.parent.glob('*/index.html')):
                    k, val = offer_for(child, slug + '-' + child.parent.name)
                    routes[child] = ({k: val} if k else {}, 'event_page')
                    if k: tour[k] = val
                routes[page] = (tour, 'tour_date')
        routes.update({base / 'index.html': (direct, 'home_card'), base / agenda / 'index.html': (direct, 'agenda_card')})
        for page, (offers, mode) in routes.items():
            ids = annotate(page, offers, mode, args.check)
            required = {v[0] for v in offers.values()}
            if required - set(ids): raise ValueError(f'Some expected links not found: {page}: {required - set(ids)}')
            total += len(ids)
            pages += 1
    print(f'{pages} páginas; {total} enlaces fechados verificados')
