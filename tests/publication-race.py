"""Run in the disposable integration database with no owner or private collection."""
import os
import subprocess
import time

db = os.environ["TEST_DATABASE_URL"]
cmd = ["psql", "-XAtq", "-v", "ON_ERROR_STOP=1", db]
def sql(statement):
    return subprocess.check_output(cmd + ["-c", statement], text=True).strip()

if sql("select exists(select from public.collection_owner) or exists(select from public.collection_private)") != "f":
    raise RuntimeError("Race fixture requires an empty staging collection")

uid = "22000000-0000-4000-8000-000000000001"
sql(f"begin; insert into auth.users(id) values ('{uid}'); insert into public.collection_owner values (1,'{uid}'); commit;")
def publish(name):
    return f"""begin;
set local role authenticated;
set local request.jwt.claims = '{{"role":"authenticated","aal":"aal1","sub":"{uid}"}}';
select public.publish_collection('{{"version":1,"cards":[{{"n":"{name}","s":"TST","c":"1","f":"","q":1}}]}}',0);
"""
with subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as first:
    try:
        first.stdin.write(publish("Race winner") + "\n\\echo WINNER_READY\n")
        first.stdin.flush()
        for line in first.stdout:
            if line.strip() == "WINNER_READY":
                break
        else:
            raise RuntimeError("First publisher did not acquire the transaction lock")
        with subprocess.Popen(cmd + ["-c", publish("Second writer") + "commit;"],
                              env={**os.environ,"PGAPPNAME":"qa-second-writer"},
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True) as second:
            try:
                for _ in range(100):
                    if sql("select exists(select from pg_stat_activity where application_name='qa-second-writer' and cardinality(pg_blocking_pids(pid))>0)") == "t":
                        break
                    time.sleep(0.1)
                else:
                    raise RuntimeError("Second publisher never overlapped the first")
            finally:
                first.stdin.write("commit;\n\\q\n")
                first.stdin.flush()
            _, err = second.communicate(timeout=15)
            if second.returncode == 0 or "Revision conflict: reload first" not in err:
                raise RuntimeError("Expected revision conflict: " + err)
    finally:
        first.stdin.close()
if sql("select count(*) from public.collection_public p join public.collection_private c using(id) where p.revision=1 and c.revision=1 and p.payload#>>'{cards,0,n}'='Race winner' and c.payload#>>'{cards,0,n}'='Race winner'") != "1":
    raise RuntimeError("Public and private snapshots disagree")
print("PASS: two overlapping PostgreSQL sessions, one commit, one revision conflict, matching snapshots")
