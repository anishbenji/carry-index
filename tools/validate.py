#!/usr/bin/env python3
"""Validate the Carry Journal data files and report what is unverified.

    uv run --no-project --python 3.12 --with-requirements tools/validate-requirements.txt python tools/validate.py [--today YYYY-MM-DD] [--report reports/validation-report.md]

Exit code 1 if any error is found. Errors block publishing; warnings do not.
"""
import argparse, datetime, glob, json, os, re, sys
from decimal import ROUND_HALF_UP, Decimal
import yaml
from jsonschema import Draft202012Validator

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
DATA = os.path.join(ROOT, 'data')
EXTRA_FIGURES = ['expands_to_l', 'compresses_to_l', 'expands_to_dims_cm', 'packed.dims_cm', 'packed.weight_with_cord_g',
                 'shoulder_strap', 'waist_fit']
TRACKED = ['name', 'price', 'release', 'volume_l', 'weight_g', 'dims_cm', 'laptop', 'opening', 'fabric.shell',
           'fabric.secondary', 'fabric.lining', 'fabric.base', 'made_in', 'warranty', 'colourways'] + EXTRA_FIGURES
LAUNCH_CRITICAL = ['name', 'price', 'volume_l', 'weight_g', 'dims_cm']
FRESH_DAYS = {'price': 30}
FRESH_DEFAULT = 180
# Records are dated in Indian time, so "today" is India's date wherever this runs: GitHub's runners are on UTC, where
# the new day starts five and a half hours later.
IST = datetime.timezone(datetime.timedelta(hours=5, minutes=30))


def today_in_india(now=None):
    return (now or datetime.datetime.now(IST)).astimezone(IST).date()


# The reader written in C: the same data as SafeLoader, many times faster. There is no fall-back, so a slow or different
# reader can never be used without anyone noticing.
if not hasattr(yaml, 'CSafeLoader'):
    raise SystemExit('validate: this PyYAML has no fast reader (CSafeLoader); install a PyYAML built with libyaml')


def read(path, loader):
    """The file's data. A tab stops the run: the fast reader takes tabs that the site's reader refuses."""
    with open(path, encoding='utf-8') as f:
        for number, line in enumerate(f, 1):
            if '\t' in line:
                raise SystemExit(f'validate: {os.path.relpath(path, ROOT)}: line {number} has a tab character; use spaces')
        f.seek(0)
        return yaml.load(f, Loader=loader)


def load(path):
    return read(path, yaml.CSafeLoader)


class RepeatedKey(yaml.MarkedYAMLError):
    """A mapping in a bag file that gives one key twice."""


def refuse_repeats(node, done):
    """Raises RepeatedKey for the first mapping under node, innermost first, that gives one key twice."""
    if id(node) in done:  # an alias is the same node again, and may point at a node that holds it
        return
    done.add(id(node))
    if isinstance(node, yaml.SequenceNode):
        for item in node.value:
            refuse_repeats(item, done)
    if not isinstance(node, yaml.MappingNode):
        return
    seen = set()
    for key, value in node.value:
        refuse_repeats(key, done)
        refuse_repeats(value, done)
    for key, _ in node.value:
        if not isinstance(key, yaml.ScalarNode):
            continue
        if (key.tag, key.value) in seen:
            raise RepeatedKey(problem='repeated key', problem_mark=key.start_mark)
        seen.add((key.tag, key.value))


class BagLoader(yaml.CSafeLoader):
    """The safe loader, refusing a repeated key as the export's YAML reader does. PyYAML keeps the last value without a
    word, so the check runs on the composed nodes, before any value can overwrite another."""

    def get_single_node(self):
        node = super().get_single_node()
        refuse_repeats(node, set())
        return node


def load_bag(path):
    return read(path, BagLoader)


def get(v, field):
    cur = v
    for part in field.split('.'):
        if not isinstance(cur, dict) or part not in cur:
            return None
        cur = cur[part]
    return cur


def resolve(variant):
    """Per-field provenance: the latest check that lists the field, or None."""
    out = {}
    for f in TRACKED:
        if get(variant, f) is None:
            continue
        hits = [c for c in variant.get('checks', []) if f in c['fields']]
        if f in EXTRA_FIGURES:
            hits = [c for c in hits if c['basis'] != 'own']
        out[f] = max(hits, key=lambda c: c['date']) if hits else None
    return out


EXPANDED = object()  # The key of the expanded bag's drawings, which no version's id can equal.
EXPANDED_VIEWS = {'front', 'side', 'back', 'three-quarter', 'open'}  # What a bag drawn at two sizes needs at both.


def check_drawings(model, label, errors, variants=()):
    """Each set of drawings: the bag's own, one true of one version only, or the bag at the size it expands to,
    or the bag in another state."""
    sets, ids = {}, {v['id'] for v in variants if v.get('record') != 'comparison'}
    for d in model.get('drawings', []):
        if 'version' in d and 'expanded' in d:
            errors.append(f'{label}: a drawing is of one version or of the expanded bag, not both')
        if 'state' in d and ('version' in d or 'expanded' in d):
            errors.append(f'{label}: a drawing of a state is not of a version or of the expanded bag too')
        key = ('state', d['state']) if 'state' in d else EXPANDED if 'expanded' in d else d.get('version')
        sets.setdefault(key, []).append(d)
    for drawings in sets.values():
        check_drawing_set(drawings, label, errors)
    states = [key for key in sets if isinstance(key, tuple)]
    if states and len(ids) > 1:
        errors.append(f'{label}: a drawing state is for a bag with one version')
    for key in states:
        views = [d.get('view') for d in sets[key] if d.get('view') != 'open']
        if len(set(views)) < len(views):
            errors.append(f'{label}: a drawing state has a view twice')
    drawn = set(sets) - {None, EXPANDED, *states}
    if drawn - ids:
        errors.append(f'{label}: a drawing\'s version must be a build of this bag')
    if set(sets) - {None} and (None not in sets or drawn >= ids):
        errors.append(f'{label}: the bag\'s own drawings must be true of at least one version')
    grown = any('expands_to_dims_cm' in v for v in variants)
    if grown != (EXPANDED in sets):
        errors.append(f'{label}: an expanded size and the drawings of it must be given together')
    elif grown and len(ids) > 1:
        errors.append(f'{label}: an expanded size is for a bag with one version')
    elif grown:
        small, large = (sorted(d.get('view', '') for d in sets.get(key, [])) for key in (None, EXPANDED))
        if small != large:
            errors.append(f'{label}: the expanded bag needs the same views as the bag at its smaller size')
        elif EXPANDED_VIEWS - set(large):
            errors.append(f'{label}: a bag drawn at two sizes needs its {min(EXPANDED_VIEWS - set(large))} view at both')


def check_drawing_set(drawings, label, errors):
    opened = [d for d in drawings if d.get('view') == 'open']
    packed = sum(d.get('view') == 'packed' for d in drawings)
    if packed and packed + len(opened) > 1:
        errors.append(f'{label}: only one unscaled drawing allowed')
    elif len(opened) > 3:
        errors.append(f'{label}: at most three open drawings')
    else:
        labels = [d.get('label', '').strip().lower() for d in opened]
        if len(set(labels)) != len(labels):
            errors.append(f'{label}: duplicate open drawing label')
        for suffix in ('open', 'open-2', 'open-3')[:len(opened)]:
            if not any(d.get('file', '').endswith(f'-sketch-{suffix}.svg') for d in opened):
                errors.append(f'{label}: expected a file ending in -sketch-{suffix}.svg')


def sides_agree(cm, inches):
    # The export's rule for one side of a size the maker printed twice (docs/units.md), in its millimetres.
    apart = abs(inches * 25.4 - cm * 10)
    # The last term is for binary arithmetic only: 4.8 in is exactly 4% from 12.7 cm.
    return apart <= cm * 10 * 0.04 + 1e-9 or (cm == int(cm) and apart < 10)


def has_litres(variant):
    return isinstance(variant.get('volume_l'), (int, float))


def check_expansion(variant, where, errors):
    if 'expands_to_l' in variant and not (has_litres(variant) and variant['expands_to_l'] > variant['volume_l']):
        errors.append(f'{where}: expands_to_l must be larger than volume_l')
    if 'compresses_to_l' in variant and not (has_litres(variant) and variant['compresses_to_l'] < variant['volume_l']):
        errors.append(f'{where}: compresses_to_l must be smaller than volume_l')
    if 'expands_to_dims_in' in variant and 'expands_to_dims_cm' not in variant:
        errors.append(f'{where}: expands_to_dims_in needs expands_to_dims_cm')
    if 'expands_to_dims_cm' in variant and not ('expands_to_l' in variant and variant.get('dims_cm')
                                                and any('expands_to_dims_cm' in c['fields'] and c['basis'] != 'own'
                                                        for c in variant.get('checks', []))):
        errors.append(f'{where}: expands_to_dims_cm needs dims_cm, expands_to_l and a check of its own')


def check_lengths(variant, where, errors):
    def check_pair(cm, inches, field):
        # The same 4% the publish export allows between two figures the maker printed (docs/units.md).
        if not (0.1 <= cm <= 500 and 0 < inches <= 100 and abs(cm - round(cm, 1)) < 1e-9
                and abs(inches * 2.54 - cm) <= 0.04 * cm):
            errors.append(f'{where}: invalid or inconsistent {field} lengths')

    packed = variant.get('packed', {})
    if 'dims_cm' in packed:
        for axis in 'hwd':
            check_pair(packed['dims_cm'][axis], packed['dims_in'][axis], f'packed.{axis}')
    if 'expands_to_dims_in' in variant and 'expands_to_dims_cm' in variant:
        for axis in 'hwd':
            check_pair(variant['expands_to_dims_cm'][axis], variant['expands_to_dims_in'][axis], f'expands_to.{axis}')
    for field in ('shoulder_strap', 'waist_fit'):
        if field not in variant:
            continue
        lengths = variant[field]
        if any(ends[0] >= ends[1] for ends in lengths.values()):
            errors.append(f'{where}: {field} ends must increase')
        for cm, inches in zip(lengths['cm'], lengths['in']):
            check_pair(cm, inches, field)


NUMBER = r'(?<![\d.,])(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?'
# The units a maker prints for each figure, with their size in the unit compared: litres, grams, ounces, cm, inches.
# "52 x 31 x 22.5 in the UK specs" and a quoted '"50 x 30 x 20" cm' are not inches.
PRINTED_UNITS = {
    ('volume', 'metric'): {r'(?:l|lts|lit(?:er|re)s?)\b': 1},
    ('weight', 'metric'): {r'kg\b': 1000, r'(?:g|gm)\b': 1},
    ('weight', 'imperial'): {r'lbs?\b': 16, r'oz\b': 1},
    ('dims', 'metric'): {r'cm\b': 1, r'mm\b': 0.1},
    ('dims', 'imperial'): {r'(?:inches\b|in\b|["”″])(?!\s*(?:cm|mm|the)\b)': 1},
}


def printed_groups(text, units):
    """The numbers the text gives in these units, in its order, those that share a unit together ("50 x 30 x 20 cm", "25–30 L")."""
    if re.search(r'\d\s+\d+/\d|[¼½¾]', text):
        return []  # No record has a fraction; reading half of one would fail a correct figure.
    text = re.sub(rf'(?<![\d.,])(\d+)\s*lbs?\b\.?,?\s*({NUMBER})\s*oz\b',
                  lambda m: f'{int(m[1]) * 16 + float(m[2])} oz', text, flags=re.I)
    groups = [(m.start(), [round(float(n.replace(',', '')) * size, 4) for n in re.findall(NUMBER, m[1])])
              for unit, size in units.items()
              for m in re.finditer(
                  rf'((?:{NUMBER}\s*[HWDL]?\s*(?:[x×/–-]|to)\s*)*{NUMBER})\s*[HWDL]?\s*{unit}', text, re.I)]
    return [group for _, group in sorted(groups)]


def printed_figures(text, units):
    return {n for group in printed_groups(text, units) for n in group}


def text_read_from(variant, text, field, source):
    """The part of a maker's text read from one page. The only page checked for a field has the whole text; read from
    several, each page has its own part, ending with its source id in brackets: "2.47 lb (us-page); 2.73 lb (home-page)"."""
    pages = {c['source'] for c in variant['checks'] if c['basis'] == 'page' and field in c['fields']}
    if pages == {source}:
        return text
    parts = [(part, next((page for page in pages if part.rstrip().endswith(f'({page})')), None)) for part in text.split(';')]
    # A page with no part of its own is one whose figures sit in another's.
    if {page for _, page in parts} != pages:
        return ''
    return '; '.join(part for part, page in parts if page == source)


def check_maker_prints(variant, where, errors, warnings):
    """`maker_prints`, the maker's figure a page shows beside ours: only for one too far from ours, by the export's
    rule, and due wherever the maker's text has one."""
    def noted(field, what, checked, units, figures, close):
        note = variant['units'][field]['maker_prints']
        if close:
            errors.append(f'{where}: maker_prints: the {what} is close to the figure shown')
        text = text_read_from(variant, variant.get('as_written', {}).get(field, ''), checked, note['source'])
        # Whole figures, their sides sorted, as a maker may print the width first.
        printed = [sorted(group) for group in printed_groups(text, units)]
        if not all(sorted(figure) in printed for figure in figures):
            errors.append(f'{where}: maker_prints: the {what} is not in the text read from its page')

    # A warning until the records that need a note have one, then an error.
    def due(what):
        warnings.append(f'{where}: the maker prints a {what} too far from the one shown, with no maker_prints')

    def weight_close(ounces, grams):
        return abs(ounces * 28.349523125 - grams) <= grams * 0.04 + 1e-9

    grams, weight = variant.get('weight_g'), variant['units']['weight']
    text = variant.get('as_written', {}).get('weight', '')
    imperial = PRINTED_UNITS['weight', 'imperial']
    if 'maker_prints' in weight:
        figures = printed_groups(weight['maker_prints']['figure'], imperial)
        noted('weight', 'weight', 'weight_g', imperial, figures, weight_close(sum(n for [n] in figures), grams))
    elif 'other-source' not in (weight['metric']['from'], weight['imperial']['from']):
        ounces = [n for group in printed_groups(text, imperial) for n in group]
        metric = [n for group in printed_groups(text, PRINTED_UNITS['weight', 'metric']) for n in group]
        # A text can list several versions or pages: its figures pair up in order, or one of them is this version's.
        if (any(not weight_close(a, b) for a, b in zip(ounces, metric)) if len(ounces) == len(metric)
                else ounces and not any(weight_close(n, grams) for n in ounces)):
            due('weight')

    dims = variant['units'].get('dims')
    if not dims:
        return
    def size_close(cm, inches):
        return all(sides_agree(a, b) for a, b in zip(cm, inches))

    cm, inches = dims['metric']['cm'], dims['imperial']['in']
    if 'maker_prints' in dims:
        note = dims['maker_prints']
        system, close = (('imperial', size_close(cm, note['in'])) if 'in' in note
                         else ('metric', size_close(note['cm'], inches)))
        noted('dims', 'size', 'dims_cm', PRINTED_UNITS['dims', system], [note.get('in') or note['cm']], close)
        # Sides in the maker's order instead of ours would read as a gap that is not there.
        sides = [n * 2.54 for n in note['in']] if 'in' in note else note['cm']
        ours = cm if 'in' in note else [n * 2.54 for n in inches]
        def apart(a, b): return sum(abs(x - y) for x, y in zip(a, b))
        if apart(sides, ours) > apart(sorted(sides), sorted(ours)) + 1:
            errors.append(f'{where}: maker_prints: the size is not height, width, depth')
        return
    text = variant.get('as_written', {}).get('dims', '')
    for system, agrees in (('metric', lambda size: size_close(size, sorted(inches))),
                           ('imperial', lambda size: size_close(sorted(cm), size))):
        # Sorted, as a maker may print the width first.
        sizes = [sorted(group) for group in printed_groups(text, PRINTED_UNITS['dims', system]) if len(group) == 3]
        if dims[system]['from'] == 'converted' and sizes and not any(agrees(size) for size in sizes):
            due('size')


def check_as_written(variant, where, errors):
    """Catch a typing slip: a maker's figure must be in the maker's text. Which of several printed figures applies (a
    range, an expanded volume, another version, height or width) is for the reviewer who reads the source.
    Returns how many figures were compared and how many were not."""
    counts = [0, 0]
    for (field, system), units in PRINTED_UNITS.items():
        text = variant.get('as_written', {}).get(field)
        entry = {'from': 'maker'} if field == 'volume' else variant.get('units', {}).get(field, {}).get(system, {})
        if text is None or entry.get('from') not in ('maker', 'other-source'):
            continue
        printed = printed_figures(text, units)
        # "Whole grams" and "Whole millimetres" in docs/units.md. Decimal, as round() takes 15.25 to 15.2.
        place = {('weight', 'metric'): '1', ('dims', 'metric'): '0.1'}.get((field, system))
        if place:
            printed = {float(Decimal(str(n)).quantize(Decimal(place), ROUND_HALF_UP)) for n in printed}
        if 'lb' in entry:
            if 'shown' not in entry:
                # Pounds are stored to two decimals (docs/units.md); a maker's ounces are kept as printed, in `shown`.
                printed |= {round(float(Decimal(n).quantize(Decimal('0.01'), ROUND_HALF_UP)) * 16, 4)
                            for n in re.findall(r'(?<![\d.,])(\d+\.\d{3})\s*lbs?\b', text, re.I)}
            ours = printed_figures(entry.get('shown', f'{entry["lb"]} lb'), units)
        else:
            volume = variant.get('volume_l')
            # An estimate is ours, so no maker's text can hold it.
            ours = entry.get('cm') or entry.get('in') or [
                entry.get('g', 'estimate' if isinstance(volume, dict) else volume)]
            if field == 'volume' and 'expands_to_l' in variant and has_litres(variant):
                # A text with one figure still has to hold the volume; the larger figure is then not compared.
                if len(printed) > 1:
                    ours.append(variant['expands_to_l'])
                else:
                    counts[1] += 1
        readable = bool(printed) and len(printed) >= len(set(ours))
        counts[not readable] += 1
        if readable and (not ours or not set(ours) <= printed):
            whose = 'maker' if entry['from'] == 'maker' else 'source'
            errors.append(f'{where}: {system} {field} {sorted(ours)} is not in the {whose}\'s text: {sorted(printed)}')
    return counts


def schema_error(e):
    """The field and the failed rule, built from the schema side only. `e.message` quotes the rejected value, and a
    pasted address can carry a signed query or a token, so no rejected value is ever echoed, except a number: it
    cannot hold one."""
    where = '/'.join(map(str, e.absolute_path)) or '(root)'
    text = f'{where}: fails the "{e.validator}" rule'
    if e.validator == 'type':
        expected = e.validator_value if isinstance(e.validator_value, list) else [e.validator_value]
        text += f' (expects {" or ".join(map(str, expected))})'
    elif e.validator == 'not' and len(e.validator_value.get('required', [])) > 1:
        text += f' ({" with ".join(e.validator_value["required"])} is not allowed here)'
    elif e.validator == 'required' and isinstance(e.instance, dict):
        text += f' (missing {", ".join(k for k in e.validator_value if k not in e.instance)})'
    if isinstance(e.instance, (int, float)):
        text += f'; got {e.instance}'
    return text


def _parse_iso_date(value):
    try:
        return datetime.date.fromisoformat(value)
    except (TypeError, ValueError):
        return None


def _source_kind(sources, sid):
    """The source's kind; None for an entry that is not a mapping, which the schema check has already reported."""
    entry = sources[sid]
    return entry.get('kind') if isinstance(entry, dict) else None


def _check_date(label, where, value, today, errors):
    parsed = _parse_iso_date(value)
    if parsed is None:
        errors.append(f'{label}: {where}: not a valid calendar date ({value})')
    elif parsed > today:
        errors.append(f'{label}: {where} dated in the future ({value})')


def _validate_card(label, v, sources, today, errors):
    card = v.get('card')
    vid = v['id']
    if card is None:
        if v.get('record') != 'comparison':
            errors.append(f'{label}: {vid}: a listed build needs a card block')
        return

    def check_source(field, sid):
        if sid not in sources:
            errors.append(f'{label}: {vid}: card.{field}: source "{sid}" is not in sources.yaml')
        elif _source_kind(sources, sid) == 'own':
            errors.append(f'{label}: {vid}: card.{field}: source "{sid}" has kind "own" (never cited in card)')

    def check_entry(field, entry):
        if entry is None:
            return
        if 'failed' in entry:
            check_source(field, entry['source'])
            _check_date(label, f'{vid}: card.{field}.failed', entry['failed'], today, errors)
        elif entry['basis'] == 'page':
            check_source(field, entry['source'])
            _check_date(label, f'{vid}: card.{field}.read', entry['read'], today, errors)
        else:
            _check_date(label, f'{vid}: card.{field}.decided', entry['decided'], today, errors)
            for sid in entry.get('looked_at', []):
                check_source(field, sid)

    for field, entry in card.items():
        if field == 'zips':
            for item in entry:
                check_entry('zips', item)
        else:
            check_entry(field, entry)


def _validate_pitch(label, m, sources, today, errors):
    pitch = m.get('pitch')
    if pitch is None:
        return
    sid = pitch['source']
    if sid not in sources:
        errors.append(f'{label}: model.pitch: source "{sid}" is not in sources.yaml')
    elif _source_kind(sources, sid) == 'own':
        errors.append(f'{label}: model.pitch: source "{sid}" has kind "own" (never cited in pitch)')
    date_key = 'failed' if 'failed' in pitch else 'decided'
    _check_date(label, f'model.pitch.{date_key}', pitch[date_key], today, errors)


def _photos_granted(brands, maker):
    """Whether the maker granted its photos; False for an entry the schema check has already reported as malformed."""
    entry = brands.get(maker)
    permission = entry.get('image_permission') if isinstance(entry, dict) else None
    return isinstance(permission, dict) and permission.get('status') == 'granted'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--today', default=today_in_india().isoformat())
    ap.add_argument('--report', default=os.path.join(ROOT, 'reports', 'validation-report.md'))
    args = ap.parse_args()
    today = datetime.date.fromisoformat(args.today)

    schema = json.load(open(os.path.join(ROOT, 'schema', 'carry-journal.schema.json'), encoding='utf-8'))
    # Apply the public export's version-field rules on top of the legacy JSON Schema.
    variant_fields = schema['$defs']['variant']['properties']
    variant_fields['short_name'] = {
        'type': 'string', 'maxLength': 200, 'pattern': r'\A\S(?:.*\S)?\Z'
    }
    variant_fields['made_in'] = {'type': ['string', 'null'], 'minLength': 1}
    errors, warnings = [], []

    def check_schema(obj, defname, label):
        v = Draft202012Validator({'$ref': f'#/$defs/{defname}', '$defs': schema['$defs']})
        ok = True
        for e in sorted(v.iter_errors(obj), key=lambda e: list(e.absolute_path)):
            errors.append(f'{label}: schema: {schema_error(e)}')
            ok = False
        return ok

    brands = load(os.path.join(DATA, 'brands.yaml'))
    materials = load(os.path.join(DATA, 'materials.yaml'))
    sources = load(os.path.join(DATA, 'sources.yaml'))
    check_schema(brands, 'brandsFile', 'brands.yaml')
    check_schema(materials, 'materialsFile', 'materials.yaml')
    check_schema(sources, 'sourcesFile', 'sources.yaml')
    if not isinstance(brands, dict):
        brands = {}
    if not isinstance(materials, dict):
        materials = {}
    if not isinstance(sources, dict):
        sources = {}
    sections = []
    for p in sorted(glob.glob(os.path.join(DATA, 'sections', '*.yaml'))):
        s = load(p)
        if check_schema(s, 'sectionFile', os.path.relpath(p, ROOT)):
            sections.append(s)

    # Semantic checks run only on bag files that passed schema validation, so a malformed record stops cleanly
    # with its schema error instead of crashing mid-report.
    bags = []
    for p in sorted(glob.glob(os.path.join(DATA, 'bags', '*', '*.yaml'))):
        rel = os.path.relpath(p, ROOT)
        try:
            b = load_bag(p)
        except RepeatedKey as e:
            # The place, never the key: the file's own text is not echoed.
            at = e.problem_mark
            errors.append(f'{rel}: YAML: repeated key at line {at.line + 1}, column {at.column + 1}')
            continue
        if check_schema(b, 'bagFile', rel):
            bags.append((rel, b))

    # ---- integrity
    model_ids, variant_ids, claim_ids = set(), set(), set()
    all_variant_ids = {v['id'] for _, b in bags for v in b['variants']}
    model_tokens = {}
    n_compared = n_not_compared = 0
    for label, b in bags:
        m = b['model']
        if m['id'] in model_ids:
            errors.append(f'{label}: duplicate model id {m["id"]}')
        model_ids.add(m['id'])
        check_drawings(m, label, errors, b['variants'])
        for key in ('brand', 'collab'):
            if key in m and m[key] not in brands:
                errors.append(f'{label}: model.{key} "{m[key]}" is not in brands.yaml')
        # A collaborator is a second maker: naming the model's own brand would credit one maker twice.
        if 'collab' in m and m['collab'] == m.get('brand'):
            errors.append(f'{label}: model.collab "{m["collab"]}" names the model\'s own brand')
        for i, photo in enumerate(m.get('photos', [])):
            if 'sha256' not in photo:
                continue
            if photo['trim']['left'] + photo['trim']['right'] >= 700:
                errors.append(f'{label}: schema: model/photos/{i}/trim: left + right must be under 700')
            if any(version not in {v['id'] for v in b['variants'] if v.get('record') != 'comparison'} for version in photo['versions']):
                errors.append(f'{label}: model.photos/{i}: versions must belong to this bag')
            maker = photo['file'].split('/')[0]
            if maker == 'carry-journal':
                continue
            if maker == 'carryology' and not re.match(r'^https://(?:www\.)?carryology\.com(?:/|$)', photo.get('credit_url', '')):
                errors.append(f'{label}: model.photos/{i}: Carryology credit_url backlink required')
            if maker not in (m['brand'], m.get('collab')):
                errors.append(f'{label}: model.photos/{i}: the file is not in the folder of the model\'s brand or collab')
            elif not _photos_granted(brands, maker):
                errors.append(f'{label}: model.photos/{i}: the image_permission of "{maker}" is not granted in brands.yaml')
        _validate_pitch(label, m, sources, today, errors)
        for v in b['variants']:
            if v.get('discontinued') and v.get('record') == 'comparison':
                errors.append(f'{label}: {v["id"]}: comparison builds cannot be discontinued')
        listed = [v for v in b['variants'] if v.get('record') != 'comparison']
        short_names = set()
        for v in b['variants']:
            raw_name = v.get('short_name')
            short_name = raw_name.lower() if isinstance(raw_name, str) else ''
            needs_name = v.get('weight_g') is not None if v.get('record') == 'comparison' else len(listed) > 1
            if needs_name and not short_name:
                errors.append(f'{label}: {v["id"]}: short_name is required')
            if short_name:
                if short_name in short_names:
                    errors.append(f'{label}: {v["id"]}: short_name is repeated')
                short_names.add(short_name)
        countries = {v['made_in'] for v in listed if v.get('made_in')}
        if len(countries) > 1:
            errors.append(f'{label}: made_in differs between listed versions')
        model_tokens[m['id']] = [m['label']] + [v['name'] for v in b['variants']]
        for v in b['variants']:
            check_expansion(v, f'{label}: {v["id"]}', errors)
            check_lengths(v, f'{label}: {v["id"]}', errors)
            compared, not_compared = check_as_written(v, f'{label}: {v["id"]}', errors)
            n_compared += compared
            n_not_compared += not_compared
            if v.get('units'):
                check_maker_prints(v, f'{label}: {v["id"]}', errors, warnings)
            # units: both systems on file, and each "converted" figure agrees with the figure it was worked out from
            un = v.get('units')
            if not un:
                errors.append(f'{label}: {v["id"]}: no units block')
            else:
                wm, wi = un['weight']['metric'], un['weight']['imperial']
                if wm['g'] != v.get('weight_g'):
                    errors.append(f'{label}: {v["id"]}: units.weight.metric.g differs from weight_g')
                if wm['from'] == 'converted' and wi['from'] == 'converted':
                    errors.append(f'{label}: {v["id"]}: weight is marked converted in both systems')
                if {wm['from'], wi['from']} == {'maker', 'other-source'}:
                    errors.append(f'{label}: {v["id"]}: weight mixes the maker\'s figure with another source\'s')
                # The same 4% the publish export allows between two figures the maker printed (docs/units.md).
                if abs(wi['lb'] * 453.59237 - wm['g']) > max(8, 0.04 * wm['g']):
                    errors.append(f'{label}: {v["id"]}: {wi["lb"]} lb and {wm["g"]} g disagree by more than 4%')
                if wi['from'] == 'converted' and abs(wi['lb'] - wm['g'] / 453.59237) > 0.0051:
                    errors.append(f'{label}: {v["id"]}: converted pounds are not the gram figure to 2 decimals')
                # Grams converted from the maker's own figure: its ounces when it prints them (27.4 oz is 777 g),
                # never pounds already rounded off them (1.71 lb would give 776 g); the export checks the same.
                oz = re.fullmatch(r'(?:(\d{1,3}) lb )?(\d{1,4}(?:\.\d{1,2})?) oz', str(wi.get('shown', '')))
                if wm['from'] == 'converted' and oz:
                    grams = (int(oz.group(1) or 0) * 16 + float(oz.group(2))) * 28.349523125
                    if abs(wm['g'] - grams) > 0.51:
                        errors.append(f'{label}: {v["id"]}: converted grams are not the maker\'s ounces to the whole gram')
                elif wm['from'] == 'converted' and abs(wm['g'] - wi['lb'] * 453.59237) > 0.51:
                    errors.append(f'{label}: {v["id"]}: converted grams are not the pound figure to the whole gram')
                dm = un.get('dims')
                if not dm and v.get('record') != 'comparison':
                    errors.append(f'{label}: {v["id"]}: a listed build needs units.dims')
                if dm:
                    cm, inch = dm['metric']['cm'], dm['imperial']['in']
                    if v.get('dims_cm') and cm != [v['dims_cm'][k] for k in 'hwd']:
                        errors.append(f'{label}: {v["id"]}: units.dims.metric.cm differs from dims_cm')
                    if dm['metric']['from'] == 'converted' and dm['imperial']['from'] == 'converted':
                        errors.append(f'{label}: {v["id"]}: dimensions are marked converted in both systems')
                    for c_cm, c_in in zip(cm, inch):
                        if (dm['metric']['from'] == dm['imperial']['from'] == 'maker'
                                and not sides_agree(c_cm, c_in)):
                            errors.append(f'{label}: {v["id"]}: {c_in} in and {c_cm} cm are too far apart')
                        if dm['metric']['from'] == 'converted' and abs(c_cm - c_in * 2.54) > 0.051:
                            errors.append(f'{label}: {v["id"]}: converted centimetres are not the inch figure to 1 decimal')
                        if dm['imperial']['from'] == 'converted' and abs(c_in - c_cm / 2.54) > 0.051:
                            errors.append(f'{label}: {v["id"]}: converted inches are not the centimetre figure to 1 decimal')
            if v['id'] in variant_ids:
                errors.append(f'{label}: duplicate variant id {v["id"]}')
            variant_ids.add(v['id'])
            if v['page'] not in sources:
                errors.append(f'{label}: {v["id"]}: page "{v["page"]}" is not in sources.yaml')
            # A shop may add the size or colour after "?", so only the address before it has to agree.
            elif 'link' in v and v['link']['url'].split('?')[0] != str((sources[v['page']] or {}).get('url')).split('?')[0]:
                errors.append(f'{label}: {v["id"]}: page "{v["page"]}" is not the page its link opens')
            fab = v['fabric']
            for mid in fab['shell'] + fab.get('secondary', []) + [fab[k] for k in ('lining_material', 'base_material') if k in fab]:
                if mid not in materials:
                    errors.append(f'{label}: {v["id"]}: material "{mid}" is not in materials.yaml')
            if v.get('discontinued'):
                page = sources.get(v['page'], {})
                if page.get('kind') not in ('maker-page', 'retailer') or not re.fullmatch(
                        r'https://web\.archive\.org/web/[0-9]{14}/https://\S+', page.get('url') or ''):
                    errors.append(f'{label}: {v["id"]}: expected a dated Wayback maker-page or retailer page')
                for field in ('price', 'link'):
                    if field in v:
                        errors.append(f'{label}: {v["id"]}: discontinued versions must have no {field}')
                if any('price' in c['fields'] for c in v['checks']):
                    errors.append(f'{label}: {v["id"]}: discontinued versions must have no price check')
            elif v.get('record') != 'comparison' and 'link' not in v:
                errors.append(f'{label}: {v["id"]}: no link out')
            if v.get('price') and v['price']['seller'] not in brands:
                errors.append(f'{label}: {v["id"]}: price.seller "{v["price"]["seller"]}" is not in brands.yaml')
            for cw in v.get('colourways', []):
                if 'shell' in cw and cw['shell'] not in fab['shell']:
                    errors.append(f'{label}: {v["id"]}: colourway "{cw["name"]}" names a shell not listed on the variant')
                if 'page' in cw and cw['page'] not in sources:
                    errors.append(f'{label}: {v["id"]}: colourway page "{cw["page"]}" is not in sources.yaml')
            for c in v.get('checks', []):
                if c['source'] not in sources:
                    errors.append(f'{label}: {v["id"]}: check source "{c["source"]}" is not in sources.yaml')
                if c['basis'] == 'sibling' and 'from' not in c:
                    errors.append(f'{label}: {v["id"]}: a sibling check must say where the value is from')
                _check_date(label, f'{v["id"]}: check', c['date'], today, errors)
            _validate_card(label, v, sources, today, errors)
        for f in b.get('features', []):
            if f['id'] in claim_ids:
                errors.append(f'{label}: duplicate id {f["id"]}')
            claim_ids.add(f['id'])
            for s in f['sources']:
                if s not in sources:
                    errors.append(f'{label}: {f["id"]}: source "{s}" is not in sources.yaml')
            for vid in f['applies_to']:
                if vid not in {v['id'] for v in b['variants']}:
                    errors.append(f'{label}: {f["id"]}: applies_to "{vid}" is not a build of this bag')
        for r in m.get('reviews', []):
            if r['source'] not in sources:
                errors.append(f'{label}: review list source "{r["source"]}" is not in sources.yaml')
        for c in b['claims']:
            if c['id'] in claim_ids:
                errors.append(f'{label}: duplicate claim id {c["id"]}')
            claim_ids.add(c['id'])
            if not c['sources']:
                errors.append(f'{label}: {c["id"]}: a pro or con needs a source')
            if c['basis'] == 'sibling' and 'from_build' not in c:
                errors.append(f'{label}: {c["id"]}: a point from another build must say which build')
            if c['basis'] == 'maker':
                errors.append(f'{label}: {c["id"]}: maker statements belong in features')
            if re.search(r'no (independent |hands-on )?review', c['text'], re.I):
                errors.append(f'{label}: {c["id"]}: says a review was not found; the review list covers that')
            for s in c['sources']:
                if s not in sources:
                    errors.append(f'{label}: {c["id"]}: source "{s}" is not in sources.yaml')
            if 'applies_to' in c and not set(c['applies_to']) < {v['id'] for v in listed}:
                errors.append(f'{label}: {c["id"]}: applies_to must name a subset of listed versions, not all')
            for vid in c.get('observed_on', []):
                if vid not in all_variant_ids:
                    errors.append(f'{label}: {c["id"]}: observed_on "{vid}" is not a variant')

    # ---- my notes
    notes_path = os.path.join(DATA, 'my-notes.yaml')
    # my-notes.yaml is private (ignored by git), so it exists only in the owner's main checkout.
    # Without it (worktrees, CI) the my_note links cannot be checked; say so instead of failing.
    notes_present = os.path.exists(notes_path)
    notes = load(notes_path) if notes_present else []
    if not check_schema(notes, 'notesFile', 'my-notes.yaml'):
        notes = []
    note_ids = {n['id'] for n in notes}
    for n in notes:
        if n['variant'] not in all_variant_ids:
            errors.append(f'my-notes.yaml: {n["id"]}: variant "{n["variant"]}" is not a build')
        if n.get('about') and n['about'] not in claim_ids:
            errors.append(f'my-notes.yaml: {n["id"]}: about "{n["about"]}" is not a line on a card')
    for label, b in bags:
        for c in b['claims']:
            if c.get('my_note') and notes_present and c['my_note'] not in note_ids:
                errors.append(f'{label}: {c["id"]}: my_note "{c["my_note"]}" is not in my-notes.yaml')

    owned_path = os.path.join(DATA, 'my-bags.yaml')
    owned = load(owned_path) if os.path.exists(owned_path) else []
    if not check_schema(owned, 'ownedFile', 'my-bags.yaml'):
        owned = []
    listed = {v['id'] for _, b in bags for v in b['variants'] if v.get('record') != 'comparison'}
    for o in owned:
        if o['variant'] not in listed:
            errors.append(f'my-bags.yaml: "{o["variant"]}" is not a listed build')

    # ---- provenance
    rows, unverified_total, verified_total = [], 0, 0
    for label, b in bags:
        for v in b['variants']:
            prov = resolve(v)
            ver = [f for f, c in prov.items() if c]
            unv = [f for f, c in prov.items() if not c]
            verified_total += len(ver)
            unverified_total += len(unv)
            for f in ([] if v.get('record') == 'comparison' else LAUNCH_CRITICAL):
                if f == 'price' and v.get('discontinued'):
                    continue
                if get(v, f) is None:
                    errors.append(f'{label}: {v["id"]}: missing launch-critical field {f}')
                elif prov.get(f) is None:
                    errors.append(f'{label}: {v["id"]}: launch-critical field {f} has no check')
            stale = []
            for f, c in prov.items():
                parsed = _parse_iso_date(c['date']) if c else None
                if parsed and (today - parsed).days > FRESH_DAYS.get(f, FRESH_DEFAULT):
                    stale.append(f)
            if stale:
                warnings.append(f'{label}: {v["id"]}: stale checks: {", ".join(stale)}')
            last = max((c['date'] for c in v.get('checks', [])), default='never')
            rows.append((b['model']['label'], v['name'] + (' (comparison build)' if v.get('record') == 'comparison' else ''), len(ver), unv, last))

    # ---- claims
    by_voice, by_status, n_features, n_computed = {}, {}, 0, 0
    for label, b in bags:
        others = [t for mid, toks in model_tokens.items() if mid != b['model']['id'] for t in toks]
        n_features += len(b.get('features', []))
        n_computed += len(b.get('computed', []))
        for c in b['claims']:
            by_voice[c.get('voice', 'not set')] = by_voice.get(c.get('voice', 'not set'), 0) + 1
            by_status[c.get('status', 'not set')] = by_status.get(c.get('status', 'not set'), 0) + 1
            if any(t in c['text'] for t in others):
                errors.append(f'{label}: {c["id"]}: text names another bag')
        for f in b.get('features', []):
            if any(t in f['text'] for t in others):
                errors.append(f'{label}: {f["id"]}: text names another bag')
        pitch = b['model'].get('pitch')
        if isinstance(pitch, dict) and isinstance(pitch.get('text'), str):
            if any(t in pitch['text'] for t in others):
                errors.append(f'{label}: model.pitch: text names another bag')
    n_claims = sum(by_voice.values())
    ev, ev_rows = {}, []
    for label, b in bags:
        for c in b.get('legacy', {}).get('claims', []):
            st = c.get('evidence', {}).get('status', 'not searched')
            ev[st] = ev.get(st, 0) + 1
            ev_rows.append((b['model']['label'], c['id'], st, c.get('evidence', {}).get('note', ''), ' '.join(c.get('outcome', []))))

    # ---- section membership
    membership = {}
    for s in sections:
        ids = []
        for _, b in bags:
            if b['model']['category'] != s['category']:
                continue
            for v in b['variants']:
                if any(materials[m].get('fibre') == 'UHMWPE' for m in v['fabric']['shell'] if m in materials):
                    ids.append(v['id'])
        membership[s['id']] = ids

    # ---- report
    L = []
    L.append(f'# Validation report\n')
    L.append(f'Run for {args.today}. {len(bags)} models, {len(variant_ids)} builds (comparison builds included), {n_claims} pros and cons, '
             f'{len(materials)} materials, {len(sources)} sources, {len(brands)} brands.\n')
    L.append(f'**{len(errors)} errors, {len(warnings)} warnings.** Errors block publishing.\n')
    if not notes_present:
        L.append('Skipped: my_note links not checked (data/my-notes.yaml is private and not present here).\n')
    if errors:
        L.append('## Errors\n')
        L += [f'- {e}' for e in errors]
        L.append('')
    if warnings:
        L.append('## Warnings\n')
        L += [f'- {w}' for w in warnings]
        L.append('')
    L.append('## Field checks per variant\n')
    L.append(f'{verified_total} field values are covered by a check; {unverified_total} are not and would show as unverified.\n')
    L.append('| Model | Variant | Checked fields | Unverified fields | Last check |')
    L.append('|---|---|---|---|---|')
    for model, name, n, unv, last in rows:
        L.append(f'| {model} | {name} | {n} | {", ".join(unv) or "none"} | {last} |')
    L.append('')
    for sid, ids in membership.items():
        L.append(f'## Section: {sid}\n')
        L.append(f'{len(ids)} variants match the section rule.\n')
    L.append('## Pros and cons\n')
    L.append(f'{n_claims} pros and cons, {n_features} maker features, {n_computed} lines computed from data.\n')
    L.append('| Voice | Count |')
    L.append('|---|---|')
    for k in sorted(by_voice):
        L.append(f'| {k} | {by_voice[k]} |')
    L.append('')
    L.append('| Status | Count |')
    L.append('|---|---|')
    for k in sorted(by_status):
        L.append(f'| {k} | {by_status[k]} |')
    L.append('')
    L.append('### What happened to each line of the old page\n')
    L.append('| Search result on the old wording | Count |')
    L.append('|---|---|')
    for k in sorted(ev):
        L.append(f'| {k} | {ev[k]} |')
    L.append('')
    L.append('| Model | Old line | Search result | What the search found | Outcome |')
    L.append('|---|---|---|---|---|')
    for row in ev_rows:
        L.append('| ' + ' | '.join(str(x).replace('|', '/') for x in row) + ' |')
    L.append('')
    os.makedirs(os.path.dirname(args.report), exist_ok=True)
    with open(args.report, 'w', encoding='utf-8') as f:
        f.write('\n'.join(L) + '\n')

    n_cmp = sum(1 for _, b in bags for v in b['variants'] if v.get('record') == 'comparison')
    print(f'{len(bags)} models, {len(variant_ids) - n_cmp} builds in sections, {n_cmp} comparison builds, '
          f'{n_claims} pros and cons, {n_features} features, {n_computed} computed')
    print(f'{verified_total} checked field values, {unverified_total} unverified')
    print(f'{n_compared} figures compared with the maker\'s text, {n_not_compared} not compared')
    if not notes_present:
        print('skipped: my_note links not checked (data/my-notes.yaml is private and not present here)')
    print(f'{len(errors)} errors, {len(warnings)} warnings -> {os.path.relpath(args.report, ROOT)}')
    for e in errors:
        print('ERROR', e)
    sys.exit(1 if errors else 0)


if __name__ == '__main__':
    main()
