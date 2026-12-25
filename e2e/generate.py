"""Writes a made-up history as a git fast-import stream. DEVELOPMENT FIXTURES, not real projects."""
import random, sys
out = sys.stdout.write; random.seed(7); mark = 0
def commit(branch, msg, t, parents, path, who="Ada Fixture <ada@example.org>"):
    global mark; mark += 1; body = f"{msg}\n{mark}\n"
    out(f"commit refs/heads/{branch}\nmark :{mark}\nauthor {who} {t} +0000\ncommitter {who} {t} +0000\ndata {len(msg)}\n{msg}\n")
    for i, p in enumerate(parents): out(f"{'merge' if i else 'from'} :{p}\n")
    out(f"M 100644 inline {path}\ndata {len(body)}\n{body}\n"); return mark
T = 1600000000
if sys.argv[1] == "ties":
    # Two branches of three commits each, made in the same three seconds, then joined.
    a = b = commit("main", "Start", T, [], "a.txt")
    for i in range(3): a = commit("main", f"Left {i + 1}", T + 10 + i, [a], "a.txt"); b = commit("right", f"Right {i + 1}", T + 10 + i, [b], "b.txt")
    commit("main", "Join right", T + 60, [a, b], "c.txt")
else:
    people = [f"Person {i} <p{i}@example.org>" for i in range(12)]; tip = commit("main", "Start", T, [], "src/0.txt"); side = {}; n = 0
    while mark < 4200:
        T += random.randint(60, 9000); who = random.choice(people); f = f"src/{random.randint(0, 40)}/{random.randint(0, 9)}.txt"; r = random.random()
        if r < 0.045 and n < 60: n += 1; side[f"work-{n:02}"] = commit(f"work-{n:02}", f"feat: begin work {n}", T, [tip], f, who)
        elif r < 0.09 and len(side) > 4: k = next(iter(side)); tip = commit("main", f"Merge branch '{k}'", T, [tip, side.pop(k)], f, who)
        elif r < 0.5 and side: k = random.choice(list(side)); side[k] = commit(k, f"fix: step on {k}", T, [side[k]], f, who)
        else: tip = commit("main", f"feat: change {mark}", T, [tip], f, who)
        if mark % 500 == 0: out(f"reset refs/tags/v{mark // 500}.0\nfrom :{tip}\n\n")
