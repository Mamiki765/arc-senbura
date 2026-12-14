# 全25地形の初期マップを docs/terrains/ と docs/data/terrains.json に書き出す。
# 使い方: python3 docs/tools/gen_terrains.py <獲得前マスタ.json>
#   獲得前マスタ = GraphQL rev2GetTerritoryAcquisitionMaster の data 部分（ログインが要る）。
import json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # docs/
M = json.load(open(sys.argv[1], encoding='utf-8'))
M = M.get('data', M)
M = M.get('rev2GetTerritoryAcquisitionMaster', M)

CELL = {c['id']: c['name'] for c in M['cell_types']}
# 地図の1文字（大文字小文字に意味あり）
CH = {'1': '.', '12': ',', '2': '_', '8': '#', '11': 't', '15': 'T', '3': 'm', '10': 'M',
      '14': 'k', '4': '~', '5': 'w', '7': 'W', '13': 'f', '6': 'x', '9': 'X'}
ORDER = ['1', '12', '2', '8', '11', '15', '3', '10', '14', '4', '5', '7', '13', '6', '9']
LEGEND = '  '.join(f'{CH[i]}={CELL[i]}' for i in ORDER)

terrains = M['organizations'][0]['locations'][0]['terrains']
os.makedirs(f'{ROOT}/terrains', exist_ok=True)
os.makedirs(f'{ROOT}/data', exist_ok=True)

index = ['# 地形（初期マップ）一覧', '',
         '獲得時に選べる全25地形の、整地前の初期マップ。どの協力組織でも地図は共通。',
         '実際の拠点は整地や建築で変わっているので、今の地図は拠点ごとのデータで確かめる。', '',
         '座標は (x, y)。左上が (0, 0)、x は右へ、y は下へ増える。64×64。司令部は4×4で、置いた座標が左上の角。', '',
         f'凡例: {LEGEND}', '',
         '|#|地形|初期予算|主な地形（マス数）|説明|', '|-|-|-|-|-|']
out_json = {'legend': {CH[i]: CELL[i] for i in ORDER}, 'note': 'rows[y][x] が (x,y) のマス。0-indexed、左上が原点。', 'terrains': []}

for n, t in enumerate(terrains, 1):
    cells = [str(c) for c in t['map_cells']]
    w, h = t['map_width'], t['map_height']
    rows = [''.join(CH.get(c, '?') for c in cells[y * w:(y + 1) * w]) for y in range(h)]
    cnt = {}
    for c in cells:
        cnt[c] = cnt.get(c, 0) + 1
    top = sorted(cnt.items(), key=lambda a: -a[1])
    counts = '、'.join(f'{CELL[c]}{k}' for c, k in top)
    fn = f'{n:02d}_{t["name"]}.md'
    L = [f'# {t["name"]}', '', t['description'], '',
         f'- 初期予算 {t["initial_funds"]}', f'- マス数: {counts}', '',
         f'凡例: {LEGEND}', '',
         '上の数字は x の1の位（10の位は10マスごとの区切り行）、左の数字は y。', '', '```',
         '    ' + ''.join(str(x // 10) if x % 10 == 0 else ' ' for x in range(w)),
         '    ' + ''.join(str(x % 10) for x in range(w))]
    L += [f'{y:>3} {r}' for y, r in enumerate(rows)]
    L += ['```', '']
    open(f'{ROOT}/terrains/{fn}', 'w', encoding='utf-8').write('\n'.join(L))
    top3 = '、'.join(f'{CELL[c]}{k}' for c, k in top[:5])
    index.append(f'|{n}|[{t["name"]}]({fn})|{t["initial_funds"]}|{top3}|{t["description"]}|')
    out_json['terrains'].append({'id': t['id'], 'name': t['name'], 'description': t['description'],
                                 'initial_funds': t['initial_funds'], 'width': w, 'height': h,
                                 'counts': {CELL[c]: k for c, k in top}, 'rows': rows})

open(f'{ROOT}/terrains/README.md', 'w', encoding='utf-8').write('\n'.join(index) + '\n')
json.dump(out_json, open(f'{ROOT}/data/terrains.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('ok', len(terrains))
