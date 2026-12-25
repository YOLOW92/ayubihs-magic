import json,sys,time,urllib.request,base64,os,socket,struct
p=sys.argv[1]; T=float(sys.argv[2]); t=time.time(); u=None; last=None
while time.time()-t<T:
    time.sleep(1)
    try: L=[x for x in json.load(urllib.request.urlopen(f'http://127.0.0.1:{p}/json',timeout=3))]
    except Exception as e: last=e; continue
    last=[(x['type'],x['title'],x['url'][:80]) for x in L]; P=[x for x in L if x['type']=='page']
    if P: u=P[0]['webSocketDebuggerUrl']
    if P and P[0]['title']=='done': break
print(last)
h,path=u[5:].split('/',1); host,port=h.split(':'); s=socket.create_connection((host,int(port))); s.sendall(f'GET /{path} HTTP/1.1\r\nHost: {h}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {base64.b64encode(os.urandom(16)).decode()}\r\nSec-WebSocket-Version: 13\r\n\r\n'.encode()); b=b''
while b'\r\n\r\n' not in b: b+=s.recv(4096)
b=b.split(b'\r\n\r\n',1)[1]; m=json.dumps({'id':1,'method':'Runtime.evaluate','params':{'expression':'JSON.stringify([window.result,document.body.innerText])','returnByValue':True}}).encode(); s.sendall(b'\x81'+(bytes([128|len(m)]) if len(m)<126 else b'\xfe'+struct.pack('>H',len(m)))+b'\0\0\0\0'+m)
def need(n):
    global b
    while len(b)<n: b+=s.recv(65536)
need(2); n=b[1]&127; o=2
if n==126: need(4); n=struct.unpack('>H',b[2:4])[0]; o=4
need(o+n); print(b[o:o+n].decode()[:3000])
