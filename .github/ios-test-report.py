"""Only emit test IDs, source locations and known diagnostic categories."""
import json
import re
import sys

for line in sys.stdin:
    try:
        event = json.loads(line)
    except ValueError:
        continue
    kind = event.get('type')
    if kind == 'testStart':
        test = event['test']
        print('Test', test['id'], 'line', test.get('line'))
    if kind in ('error', 'print'):
        error = event.get('error', event.get('message', ''))
        stack = event.get('stackTrace', '')
        locations = re.findall(r'[a-z_]+\.dart:\d+(?::\d+)?', error + stack)
        categories = re.findall(
            r'Expected:|Actual:|exactly one|found [0-9]+|no matching|'
            r'Bad state|timed out|overflowed|Assertion failed|Failed assertion|'
            r'pending timer|[A-Za-z]+(?:Exception|Error)|disposed|'
            r'not registered|not initialized|Multiple exceptions|'
            r'not reset|invariant|not empty|did not complete|'
            r'offset|No element|Too many elements|'
            r'Finder|Semantics|Platform|resampling|binding', error)
        if categories or locations or kind == 'error':
            print('Diagnostic', event.get('testID'), categories[:25], locations[:20])
    if kind == 'testDone' and event.get('result') != 'success':
        print('Failed test', event['testID'])
    if kind == 'done':
        print('Suite success:', event.get('success'))
