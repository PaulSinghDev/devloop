#!/bin/bash

# 1. Read input from Claude (stdin)
JSON_INPUT=$(cat)

# 2. Extract details using Python
DETAILS=$(echo "$JSON_INPUT" | python3 -c "
import sys, json
try:
    data = json.load(sys.stdin)
    tool = data.get('tool_name', 'Unknown Tool')
    input_data = data.get('tool_input', {})
    if tool == 'Bash':
        print(f'Bash: {input_data.get(\"command\", \"\")}')
    elif tool in ['Edit', 'Write', 'Read']:
        print(f'{tool}: {input_data.get(\"file_path\", \"\")}')
    else:
        print(f'Requesting: {tool}')
except:
    print('Claude needs permission')
")

# 3. Detect the current Terminal Bundle ID
# We check the $TERM_PROGRAM variable to see which app is running this script.


# 4. Send notification
terminal-notifier -title "Claude Code" -message "$DETAILS" -activate "com.microsoft.VSCode" -sound Tink