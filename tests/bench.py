#!/usr/bin/env python3
"""Several real Claude Code sessions at once: how many Chrome actions land in the wrong profile?

This script plays the model and the desktop app's Chrome server, which has ONE active
profile for all sessions. So it needs no account, no Chrome and nothing from the network.
Claude Code itself is the real one, with this mod installed the way a user does it.
Both ways run at the same time, each in a home folder of its own. That takes about a
minute and a half.

    python3 tests/bench.py                          uses the `claude` on your PATH
    CLAUDE=/path/to/claude python3 tests/bench.py   uses another one
"""
import json
import os
import random
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CLAUDE = os.environ.get('CLAUDE') or shutil.which('claude') or sys.exit('claude is not on the PATH')
SERVER = 'claude-in-chrome'
TOOL = f'mcp__{SERVER}__'
WORK, PERSONAL, CLIENT = (f'{c * 8}-1111-4111-8111-111111111111' for c in 'abc')
NAMES = {'profiles': [{'name': 'Work', 'deviceId': WORK, 'aliases': ['Acme']},
                      {'name': 'Personal', 'deviceId': PERSONAL}, {'name': 'Client', 'deviceId': CLIENT}]}
# who, the name it asks for, the profile behind it. Two sessions share one profile.
SESSIONS = [('a', 'the Work Chrome', WORK), ('b', 'personal', PERSONAL), ('c', 'Client', CLIENT), ('d', 'Acme', WORK)]
ROUNDS = 8
LONG = 60  # seconds of one long action: longer than Claude Code lets a mod wait on a timer (40)
LIMIT = 240


class Chrome:
    """The app's Chrome server: whoever picked last decides where everything goes."""

    def __init__(self):
        self.lock, self.active, self.actions, self.picks = threading.Lock(), None, [], 0

    def answer(self, tool, args):
        if tool == 'list_connected_browsers':
            return json.dumps([{'deviceId': p['deviceId'], 'name': f'Browser {n + 1}'} for n, p in enumerate(NAMES['profiles'])]), False
        if tool == 'select_browser':
            time.sleep(random.uniform(.03, .25))
            if args.get('deviceId') not in (WORK, PERSONAL, CLIENT):
                return f'No connected browser has deviceId "{args.get("deviceId")}".', True
            with self.lock:
                self.active, self.picks = args['deviceId'], self.picks + 1
            return 'Selected browser "Browser 1".', False
        time.sleep(random.choice([0, .05, .2, .5]))  # the app sends a moment after it was asked
        with self.lock:
            sent_to, began = self.active, time.time()
        time.sleep(args.get('duration') or random.choice([.05, .2, .5]))
        with self.lock:
            self.actions.append({'who': args['who'], 'want': args['want'], 'to': sent_to, 'began': began, 'ended': time.time()})
        return 'done', False


def steps(who, name, want):
    """What the played model does: pick by name, pick with the deviceId it is told, then work."""
    act = {'action': 'left_click', 'tabId': 1, 'who': who, 'want': want}
    work = [('computer', dict(act)) for _ in range(ROUNDS)]
    if who == 'a':
        work[2] = ('computer', {**act, 'action': 'wait', 'duration': LONG})
    return [('select_browser', {'deviceId': name}), ('select_browser', {'deviceId': want}), *work]


class Model(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    said = {}  # what each session's Claude was told, to look at when something is off

    def log_message(self, *_):
        pass

    def reply(self, body, kind='application/json'):
        self.send_response(200)
        self.send_header('content-type', kind)
        self.send_header('content-length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self.reply(b'{}')

    do_HEAD = do_GET

    def do_POST(self):
        asked = json.loads(self.rfile.read(int(self.headers.get('content-length') or 0)) or b'{}')
        if 'count_tokens' in self.path:
            return self.reply(b'{"input_tokens": 100}')
        block = {'type': 'text', 'text': 'finished'}
        who = re.search(r'SESSION (\w)', json.dumps(asked.get('messages', [])[:3]))
        if who and asked.get('tools'):
            turns = [m for m in asked['messages'] if m['role'] == 'assistant' and 'tool_use' in json.dumps(m['content'])]
            self.said[who[1]] = json.dumps([m['content'] for m in asked['messages'] if m['role'] == 'user'][1:])
            todo = steps(*next(s for s in SESSIONS if s[0] == who[1]))
            if len(turns) < len(todo):
                tool, args = todo[len(turns)]
                block = {'type': 'tool_use', 'id': f'toolu_{who[1]}{len(turns)}_{random.randrange(10**9)}', 'name': TOOL + tool, 'input': args}
        stop = 'tool_use' if block['type'] == 'tool_use' else 'end_turn'
        message = {'id': f'msg_{random.randrange(10**9)}', 'type': 'message', 'role': 'assistant', 'model': asked.get('model', 'x'), 'content': [block],
                   'stop_reason': stop, 'stop_sequence': None, 'usage': {'input_tokens': 10, 'output_tokens': 10}}
        if not asked.get('stream'):
            return self.reply(json.dumps(message).encode())
        if stop == 'tool_use':
            start, delta = {**block, 'input': {}}, {'type': 'input_json_delta', 'partial_json': json.dumps(block['input'])}
        else:
            start, delta = {'type': 'text', 'text': ''}, {'type': 'text_delta', 'text': block['text']}
        events = [('message_start', {'message': {**message, 'content': [], 'stop_reason': None}}),
                  ('content_block_start', {'index': 0, 'content_block': start}), ('content_block_delta', {'index': 0, 'delta': delta}),
                  ('content_block_stop', {'index': 0}),
                  ('message_delta', {'delta': {'stop_reason': stop, 'stop_sequence': None}, 'usage': {'output_tokens': 10}}), ('message_stop', {})]
        self.reply(''.join(f'event: {n}\ndata: {json.dumps({"type": n, **d})}\n\n' for n, d in events).encode(), 'text/event-stream')


def environment(home, port=None):
    """A home folder of its own. On Windows no HOME, as there usually is none."""
    keep = ('PATH', 'SYSTEMROOT', 'SYSTEMDRIVE', 'COMSPEC', 'PATHEXT', 'TEMP', 'TMP', 'TMPDIR', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA', 'PROGRAMFILES', 'WINDIR')
    env = {k: v for k, v in os.environ.items() if k.upper() in keep}
    env.update({'USERPROFILE' if os.name == 'nt' else 'HOME': home, 'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC': '1', 'DISABLE_AUTOUPDATER': '1'})
    if port:
        env.update({'ANTHROPIC_BASE_URL': f'http://127.0.0.1:{port}', 'ANTHROPIC_API_KEY': 'not-a-key', 'ENABLE_TOOL_SEARCH': 'false'})
    return env


def session(who, home, port, chrome, result):
    """One real Claude Code process, started as an app does it, with the played Chrome server."""
    config = os.path.join(home, 'mcp.json')
    command = [CLAUDE, '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--model', 'claude-sonnet-5-6',
               '--allowedTools', f'mcp__{SERVER}', '--mcp-config', config, '--debug-file', os.path.join(home, f'{who}.debug')]
    p = subprocess.Popen(command, env=environment(home, port), cwd=home, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                         stderr=open(os.path.join(home, f'{who}.err'), 'w'), text=True, encoding='utf-8', bufsize=1)
    lock = threading.Lock()
    timer = threading.Timer(LIMIT, p.kill)
    timer.start()

    def send(message):
        with lock:
            p.stdin.write(json.dumps(message) + '\n')
            p.stdin.flush()

    def serve(request_id, m):
        method, answer = m.get('method'), {}
        if method == 'initialize':
            answer = {'protocolVersion': m['params']['protocolVersion'], 'capabilities': {'tools': {}}, 'serverInfo': {'name': SERVER, 'version': '1'}}
        elif method == 'tools/list':
            schema = {'type': 'object', 'properties': {}, 'additionalProperties': True}
            answer = {'tools': [{'name': n, 'description': n, 'inputSchema': schema} for n in ('computer', 'select_browser', 'list_connected_browsers')]}
        elif method == 'tools/call':
            text, is_error = chrome.answer(m['params']['name'], m['params'].get('arguments') or {})
            answer = {'content': [{'type': 'text', 'text': text}], 'isError': is_error}
        send({'type': 'control_response', 'response': {'subtype': 'success', 'request_id': request_id, 'response': {
            'mcp_response': {'jsonrpc': '2.0', 'id': m.get('id', 0), 'result': answer}}}})

    send({'type': 'control_request', 'request_id': 'init', 'request': {'subtype': 'initialize', 'sdkMcpServers': [SERVER]}})
    send({'type': 'user', 'message': {'role': 'user', 'content': f'SESSION {who}'}, 'parent_tool_use_id': None, 'session_id': ''})
    for line in p.stdout:
        try:
            m = json.loads(line)
        except ValueError:
            continue
        if m.get('type') == 'control_request' and m['request']['subtype'] == 'mcp_message':
            threading.Thread(target=serve, args=(m['request_id'], m['request']['message']), daemon=True).start()
        elif m.get('type') == 'result':
            result[who] = m.get('subtype')
            p.stdin.close()
            break
    p.wait(timeout=30)
    timer.cancel()


def run(is_paused, out):
    """All sessions at once. Paused, the mod steps aside: Claude Code as it is without it."""
    home = os.path.realpath(tempfile.mkdtemp(prefix='chrome-lanes-'))
    os.makedirs(os.path.join(home, '.claude'))
    with open(os.path.join(home, 'mcp.json'), 'w', encoding='utf-8') as f:
        json.dump({'mcpServers': {SERVER: {'type': 'sdk', 'name': SERVER}}}, f)
    with open(os.path.join(home, '.claude', 'chrome-lanes.json'), 'w', encoding='utf-8') as f:
        json.dump({**NAMES, 'paused': is_paused}, f)
    done = subprocess.run([CLAUDE, 'plugin', 'install', 'chrome-lanes', '--marketplace', REPO], capture_output=True, text=True, encoding='utf-8', env=environment(home), cwd=home)
    if done.returncode != 0:
        out[is_paused] = {'text': 'The install failed: ' + done.stdout + done.stderr, 'home': home}
        return
    model = type('ThisModel', (Model,), {'said': {}})
    web = ThreadingHTTPServer(('127.0.0.1', 0), model)
    threading.Thread(target=web.serve_forever, daemon=True).start()
    chrome, result, began = Chrome(), {}, time.time()
    threads = [threading.Thread(target=session, args=(who, home, web.server_address[1], chrome, result)) for who, _, _ in SESSIONS]
    [t.start() for t in threads]
    [t.join() for t in threads]
    wrong = [a for a in chrome.actions if a['to'] != a['want']]
    mine = {who: sorted((a for a in chrome.actions if a['who'] == who), key=lambda a: a['began']) for who, _, _ in SESSIONS}
    pause = max((b['began'] - a['ended'] for m in mine.values() for a, b in zip(m, m[1:])), default=0)
    text = (f"{'Mod paused' if is_paused else 'Mod on':10} {len(chrome.actions):3} actions, {len(wrong):2} in the wrong profile | "
            f'{chrome.picks} changes of profile, longest wait {pause:.0f} s, {time.time() - began:.0f} s in all')
    out[is_paused] = {'text': text, 'home': home, 'sent': len(chrome.actions), 'wrong': len(wrong), 'ended': result, 'said': model.said}


def main():
    sys.stdout.reconfigure(encoding='utf-8')  # Windows' own cannot print every character
    version = subprocess.run([CLAUDE, '--version'], capture_output=True, text=True, env=environment(tempfile.gettempdir())).stdout.strip()
    print(version, 'on', sys.platform, flush=True)
    out = {}
    ways = [threading.Thread(target=run, args=(is_paused, out)) for is_paused in (True, False)]
    [w.start() for w in ways]
    [w.join() for w in ways]
    paused, on = out[True], out[False]
    print(paused['text'], on['text'], sep='\n')
    is_good = (on.get('sent') == len(SESSIONS) * ROUNDS and on['wrong'] == 0 and paused.get('wrong', 0) > 0
               and set(on['ended'].values()) == {'success'})
    if not is_good:
        print('sessions ended with:', on.get('ended'), '| look into', on['home'])
        for who, text in sorted(on.get('said', {}).items()):
            print(f'--- {who} was told:', text[:3000])
    print('PASSED' if is_good else 'FAILED', flush=True)
    for way in (paused, on) if is_good else ():
        shutil.rmtree(way['home'], ignore_errors=True)
    os._exit(0 if is_good else 1)


if __name__ == '__main__':
    main()
