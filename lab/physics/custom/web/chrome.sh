cd /content/custom/web; P=$((9200 + RANDOM % 500)); python3 serve.py . $P $2 > serve.log 2>&1 & S=$!
cd /content/custom/web; P=; for i in 1 2 3 4 5 6 7 8 9 10; do sleep 0.5; P=$(tr '\0' ' ' < /proc/$S/cmdline | awk '{print $4}'); [ -n "$P" ] && break; done
D=$(mktemp -d); timeout ${T:-80} google-chrome --headless=new --no-sandbox --disable-gpu --user-data-dir=$D --remote-debugging-port=$((P + 600)) "http://127.0.0.1:$P/index.html?$1" > chrome.log 2>&1 & C=$!
python3 cdp.py $((P + 600)) ${T:-80}; kill $C $S; sleep 1; rm -rf "$D"
