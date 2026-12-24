"""素材来源把关（sim 上跑）：python pick.py <FSD50K 元数据目录>
许可字段是 CC0 还不够：说明里写着"用了某某的声音"的是二次混音，上游许可查不到，一律不用。
对 sources.json 逐条查：许可必须是 CC0；说明命中可疑词的，必须在 SEEN 里（人工读过、确认是本人录制或合成、或美国政府公有领域视频）。"""
import json, os, re, sys
BAD = {'177556', '132929', '105301', '366086', '366088', '366090', '414050', '427417', '186956', '186951', '186967', '131385', '336888', '278138', '171971', '315826', '353928'}  # 混了别人素材的
SEEN = set('60002 60016 60023 132861 149966 162260 162261 162417 162439 189446 164472 184275 189778 195738 203372 203373 203374 203375 203377 203379 203380 214872 237974 243778 245372 319184 329744 340494 340566 340583 340632 340634 346299 386379 396429 399449 399453 400866 400997 430977 434126'.split())
PAT = re.compile(r'sampl|free ?sound|other (member|user)|remix|\bpacks?\b|mix(ed)? (of|from|with)|layer|combin|composit|together|taken from|sourced?\b|extract|created using|made (from|with|using)|credits?|based on|edit(ed)? (of|from|version)|movie|film|youtube|video|game', re.I)
if __name__ == '__main__':
    D = {}; S = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'sources.json'))); n = 0
    for sp in ('dev', 'eval'): D.update(json.load(open(f'{sys.argv[1]}/{sp}_clips_info_FSD50K.json')))
    for i in S:
        d = re.sub(r'\s+', ' ', re.sub('<[^>]+>', ' ', D[i]['description'])); why = '许可不是 CC0' if 'publicdomain/zero' not in D[i]['license'] else '已知二次混音' if i in BAD else '说明可疑，没人看过' if PAT.search(d) and i not in SEEN else ''
        if why: n += 1; print(i, why, '|', d[:300])
    print(len(S), '段，问题', n); sys.exit(n > 0)
