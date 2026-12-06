"""Build the local weather lookup from GeoNames DE.zip (CC BY 4.0)."""
import hashlib
import json
from pathlib import Path
import re
import sys
from zipfile import ZipFile

source = Path(sys.argv[1])
output = Path(__file__).resolve().parents[1] / 'vendor-inputs' / 'postcodes'
rows = {}
with ZipFile(source) as archive:
    info = archive.getinfo('DE.txt')
    for line in archive.read(info).decode('utf-8').splitlines():
        country, code, name, *_, lat, lon, accuracy = line.split('\t')
        if country != 'DE' or not re.fullmatch(r'[0-9]{5}', code) or not name or not accuracy.isdecimal():
            continue
        latitude, longitude = float(lat), float(lon)
        if not (47 <= latitude <= 56 and 5 <= longitude <= 16):
            continue
        # Favor GeoNames' measured centroid over a place match or estimated point.
        # For equal accuracy use a short place label and stable tie breakers.
        rank = (-int(accuracy), len(name), name, latitude, longitude)
        if code not in rows or rank < rows[code][0]:
            rows[code] = (rank, [name, latitude, longitude])

output.mkdir(parents=True, exist_ok=True)
data = {code: row for code, (_, row) in sorted(rows.items())}
encoded = (json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n').encode()
(output / 'de.json').write_bytes(encoded)
provenance = {
    'source': 'https://download.geonames.org/export/zip/DE.zip',
    'sourceDate': '%04d-%02d-%02d' % info.date_time[:3],
    'sourceSha256': hashlib.sha256(source.read_bytes()).hexdigest(),
    'outputSha256': hashlib.sha256(encoded).hexdigest(),
    'attribution': 'GeoNames (https://www.geonames.org/)',
    'license': 'CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)',
    'transformation': 'Select one representative named point per five-digit code, favoring higher recorded accuracy.',
    'entries': len(data),
}
(output / 'provenance.json').write_text(json.dumps(provenance, indent=2) + '\n')
