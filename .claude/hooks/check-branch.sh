#!/bin/bash

# Get current branch name
BRANCH=$(git branch --show-current 2>/dev/null)

# Define protected branches
if [[ "$BRANCH" == "main" ]] || [[ "$BRANCH" == "master" ]]; then
    echo "❌ BLOCKING ACTION: PROTECTED BRANCH ($BRANCH)" >&2
    
    # We use XML tags here because Claude prioritizes them in its context window
    echo "<system_instruction>" >&2
    echo "  You are currently on '$BRANCH' which is protected." >&2
    echo "  1. STOP your current attempt to edit files." >&2
    echo "  2. EXECUTE the following command immediately and replace <BRANCH-NAME> with the name of the branch which relates to the change you are making:" >&2
    echo "     git checkout -b <BRANCH-NAME>" >&2
    echo "  3. RETRY your original operation." >&2
    echo "</system_instruction>" >&2
    # Exit code 1 indicates a runtime error that the agent can attempt to fix.
    # Exit code 2 would tell the agent to give up entirely.
    exit 1 
fi

exit 0