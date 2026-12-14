# サポートNPCの一覧を docs/npcs.md に書き出す。
# 使い方: python3 docs/tools/gen_npcs.py docs/data/facility_master_2026-12-13.json <獲得前マスタ.json>
import json, os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
F = json.load(open(sys.argv[1], encoding='utf-8'))
M = json.load(open(sys.argv[2], encoding='utf-8'))
M = M.get('data', M); M = M.get('rev2GetTerritoryAcquisitionMaster', M)
R = {r['id']: r['name'] for r in M['resources']}
def fmt(s):
    out = []
    for p in (s or '').split(','):
        if not p: continue
        rid, amt = p.split(':')
        a = int(amt)
        out.append(f"{R.get(rid, rid)}{'+' if a > 0 else ''}{a}")
    return '、'.join(out) or '-'
L = ['# サポートNPC一覧', '',
     f'取得 {F["fetched"][:10]}（拠点詳細の support_npc.candidates）。数値は1日あたり（Lv1拠点での値）。', '',
     '- 1拠点に1人。建築費0、NPCハウスは整地マスにだけ置ける（置くのは無料、移動も可）。',
     '- 変更は1日1回。最低1日で入れ替えられる。アカウントでの人数制限はない。',
     '- 周囲4マスの不満系イベント発生率×50%（どのNPCも同じと見られる）。',
     '- マイナスの資源は毎日消費する。足りないと動かないので、定期取引（自動購入）で最低確保量を決めておく。',
     '- 人員は要らない。', '',
     '|NPC|生産・消費/日|', '|-|-|']
for c in F['npc_candidates']:
    L.append(f"|{c['name']}|{fmt(c['production_materials'])}|")
open(f'{ROOT}/npcs.md', 'w', encoding='utf-8').write('\n'.join(L) + '\n')
print('ok', len(F['npc_candidates']))
