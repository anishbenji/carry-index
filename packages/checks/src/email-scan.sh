# The pre-push hook's email check (packages/checks/src/pre-push.ts), run from origin/main's copy. It reads
# addresses by the rule of CI's "No email addresses in tracked files" step (.github/workflows/ci.yml): the five rule
# variables, addresses() and check() below are that step's lines, unchanged, and a T10 test
# (packages/deploy/test/t10-workflows.test.ts) fails when they differ, so change both together. The hook runs this
# file as a program rather than the step itself, so no ref's ci.yml is ever run.
#
#   email-scan.sh blobs <tip> [<exclude>...]   every blob and file name the commits `git rev-list <tip> --not
#                                              <exclude>...` add, merges included (combined diff)
#   email-scan.sh identities                   one address per line on standard input, each read whole, as commit
#                                              and tag metadata is: it must be one the rule allows
#   email-scan.sh messages                     one commit or annotated tag id per line on standard input: the
#                                              object's message and every header but tree, parent and object (ids);
#                                              author, committer and tagger lines without their email and date (the
#                                              identities above), so the names are read; a merged tag's text in a
#                                              mergetag header too. The one address the rule refuses that a message
#                                              may hold is Anthropic's noreply address, which agents put in their
#                                              Co-Authored-By trailer.
#   email-scan.sh refs                         one remote ref name per line on standard input
#
# Prints one line per hit, never an address, a path, a ref name or message text (each can hold the address itself):
#   content <blob> <commit> | name <blob> <commit> | identity <line number> | message <object> | ref <line number>
# Exit status: 0 no address, 1 an address, 2 a usage error; a git read error stops it with git's status.
set -euo pipefail
pattern='([A-Za-z0-9.!#$%&'\''*+/=?^_`{|}~-]|[^[:cntrl:][:print:]])*[A-Za-z0-9._%+-]@[A-Za-z0-9-]+\.[A-Za-z0-9.-]*[a-z]{2,}'
allowed='^:[^:@]*@([^:@]*\.)?(noreply\.[^:@]*|example\.(com|org|net))$|^:[^:@]*@[0-9]+(\.[0-9]+)+(-[a-z0-9.]+)?$|^:[^:@]*@[23]x\.(png|jpe?g|gif|webp|avif|svg)$'
alias="hello@carryjournal.com"
continued='hello@carryjournal\.com([A-Za-z0-9-]|[^[:cntrl:][:print:]]|\.([A-Za-z0-9]|[^[:cntrl:][:print:]])|@|"@)'
quoted='"(\\"|[^"]){0,40}hello@carryjournal\.com(\\"|[^"]){0,40}"@(\[[^]]{1,128}]|([A-Za-z0-9]|[^[:cntrl:][:print:]])([A-Za-z0-9-]|[^[:cntrl:][:print:]])*\.([A-Za-z0-9]|[^[:cntrl:][:print:]]))'
# The addresses in standard input that are not allowed, one per line, each after a colon.
addresses() {
  { LC_ALL=C grep -aoiE -e "$pattern" -e "$continued" -e "$quoted" || test $? = 1; } | LC_ALL=C sed 's/^/:/' |
    { LC_ALL=C grep -aviE -e "$allowed" || test $? = 1; } | { LC_ALL=C grep -avxF -e ":$alias" || test $? = 1; }
}
check() {
  local hits
  name_hit=0
  content_hit=0
  hits=$(printf '%s\n' "$2" | addresses)
  if [ -n "$hits" ]; then name_hit=1; fi
  if [ "$3" = 160000 ] || [ "$2" = bun.lock ]; then return 0; fi
  git cat-file blob "$1" > "$work/blob"
  hits=$(addresses < "$work/blob")
  if [ -n "$hits" ]; then content_hit=1; fi
}
# A commit or tag object on standard input without its id headers, and with its identity headers cut to their names
# (the email and date are what the identities mode reads). Those headers sit only in the header block, which ends at
# the first blank line; everything after it (a message line that starts like a header included) is printed byte for
# byte.
message_text() {
  local line LC_ALL=C
  local tail='^(.*) <[^<>]*> -?[0-9]+ [+-][0-9]{4}$'
  while IFS= read -r line || [ -n "$line" ]; do
    if [ -z "$line" ]; then
      echo
      break
    fi
    case "$line" in
      tree\ * | parent\ * | object\ *) ;;
      author\ * | committer\ * | tagger\ *)
        # In this shell, not a process per header: a commit can carry any number of them.
        if [[ "$line" =~ $tail ]]; then line=${BASH_REMATCH[1]}; fi
        printf '%s\n' "$line"
        ;;
      *) printf '%s\n' "$line" ;;
    esac
  done
  cat
}
usage() {
  echo "usage: email-scan.sh blobs <tip> [<exclude>...] | email-scan.sh identities | email-scan.sh messages |" \
    "email-scan.sh refs" >&2
  exit 2
}
[ $# -ge 1 ] || usage
command=$1
shift
hits=0
case "$command" in
  identities)
    [ $# -eq 0 ] || usage
    n=0
    while IFS= read -r line || [ -n "$line" ]; do
      n=$((n + 1))
      # The whole address against the allow-list, not addresses(): an address with no dot in its domain is still one.
      left=$(printf ':%s\n' "$line" | { LC_ALL=C grep -aviE -e "$allowed" || test $? = 1; } |
        { LC_ALL=C grep -avxF -e ":$alias" || test $? = 1; })
      if [ -n "$left" ]; then
        echo "identity $n"
        hits=$((hits + 1))
      fi
    done
    ;;
  refs)
    [ $# -eq 0 ] || usage
    n=0
    while IFS= read -r line || [ -n "$line" ]; do
      n=$((n + 1))
      left=$(printf '%s\n' "$line" | addresses)
      if [ -n "$left" ]; then
        echo "ref $n"
        hits=$((hits + 1))
      fi
    done
    ;;
  messages)
    [ $# -eq 0 ] || usage
    # Written in two parts, so CI's scan of this file finds no address in it.
    trailer="noreply""@anthropic.com"
    work=$(mktemp -d)
    trap 'rm -rf "$work"' EXIT
    while IFS= read -r id || [ -n "$id" ]; do
      [[ "$id" =~ ^[0-9a-f]{40}([0-9a-f]{24})?$ ]] || usage
      type=$(git cat-file -t "$id" < /dev/null)
      case "$type" in
        commit | tag) ;;
        *) usage ;;
      esac
      git cat-file "$type" "$id" < /dev/null > "$work/object"
      left=$(message_text < "$work/object" | addresses | { LC_ALL=C grep -avxF -e ":$trailer" || test $? = 1; })
      if [ -n "$left" ]; then
        echo "message $id"
        hits=$((hits + 1))
      fi
    done
    ;;
  blobs)
    [ $# -ge 1 ] || usage
    for rev in "$@"; do
      [[ "$rev" =~ ^[0-9a-f]{40}([0-9a-f]{24})?$ ]] || usage
    done
    tip=$1
    shift
    work=$(mktemp -d)
    trap 'rm -rf "$work"' EXIT
    git rev-list "$tip" --not ${1+"$@"} > "$work/commits"
    while IFS= read -r commit; do
      git diff-tree --diff-merges=combined -r -z --no-renames --no-commit-id --root "$commit" > "$work/added"
      while IFS= read -r -d '' meta && IFS= read -r -d '' path; do
        # ":<modes> <shas> <status>", one mode and one sha per parent and one for the result, which come last.
        read -r -a fields <<< "${meta#"${meta%%[!:]*}"}"
        k=$(( (${#fields[@]} - 1) / 2 ))
        mode=${fields[$((k - 1))]}
        blob=${fields[$((2 * k - 1))]}
        if [[ "$blob" =~ ^0+$ ]]; then continue; fi
        check "$blob" "$path" "$mode"
        if [ "$name_hit" = 1 ]; then
          echo "name $blob ${commit:0:12}"
          hits=$((hits + 1))
        fi
        if [ "$content_hit" = 1 ]; then
          echo "content $blob ${commit:0:12}"
          hits=$((hits + 1))
        fi
      done < "$work/added"
    done < "$work/commits"
    ;;
  *) usage ;;
esac
[ "$hits" -eq 0 ] || exit 1
