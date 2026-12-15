"""Package reviewed SQL inputs into the existing CLI-generated migration, offline."""
from pathlib import Path
import hashlib,json
root=Path(__file__).resolve().parent
components=['schema','routines','stripe-direct-gate','triggers','security','standalone-boundaries']
targets=list((root/'migrations').glob('*standalone_fulfillment_extraction.sql'))
if len(targets)!=1:raise SystemExit('Expected exactly one CLI-created standalone migration.')
p=targets[0]
p.write_text('-- Standalone fulfillment extraction. No users, records, credentials or named account grants seeded.\n-- Reviewed empty target only; never shared Suite.\n'+ '\n'.join('-- SECTION: '+f+'\n'+(root/(f+'.sql')).read_text() for f in components))
paths=[root/(f+'.sql') for f in components]+[p,root/'source-manifest.json',root/'adapter-manifest.json',root/'routine-signatures.json']
(root/'artifact-hashes.json').write_text(json.dumps({str(f.relative_to(root)):hashlib.sha256(f.read_bytes()).hexdigest() for f in paths},indent=2)+'\n')
print(p.name)
