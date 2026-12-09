# The shared email check for CI and the pre-push hook. The hook runs origin/main's copy of this program.
#
#   email-scan.sh [ci]                         every tracked blob and file name, plus the pull request's added blobs
#                                              and names when EVENT_NAME=pull_request and BASE_SHA names its base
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
# Names, contents and Git metadata can contain the address itself, so diagnostics use counts, ids and line numbers.
# Find a tracked file by its blob id with `git ls-files -s | grep <id>`, or any blob with
# `git log --all --find-object=<id>`. The hook's modes print one line per hit:
#   content <blob> <commit> | name <blob> <commit> | identity <line number> | message <object> | ref <line number>
# Exit status: 0 no address, 1 an address, 2 a usage error; a git read error stops it with git's status.
set -euo pipefail
# Read bytes so a non-ASCII local part still matches as a whole. The narrower final character excludes scoped
# package names that start after a quote or backtick.
local_part='([A-Za-z0-9.!#$%&'\''*+/=?^_`{|}~-]|[^[:cntrl:][:print:]])*[A-Za-z0-9._%+-]'
domain='[A-Za-z0-9-]+\.[A-Za-z0-9.-]*[a-z]{2,}'
pattern="$local_part@$domain"
allowed='^:[^:@]*@([^:@]*\.)?(noreply\.[^:@]*|example\.(com|org|net))$|^:[^:@]*@[0-9]+(\.[0-9]+)+(-[a-z0-9.]+)?$|^:[^:@]*@[23]x\.(png|jpe?g|gif|webp|avif|svg)$'
# A longer domain or a second separator belongs to the same match, so the exact alias exception cannot allow
# it. A non-ASCII byte abutting the alias also makes it ineligible, even when it is punctuation. A complete
# quoted mailbox around the alias (site audit 66) is likewise refused. Keep the 40-character spans in sync
# with QUOTED_SPAN in the deploy gate. macOS grep can pick a different start if the patterns are joined.
# Keep the alias separated from these characters in comments and docs because this scan reads its own source.
alias="hello@carryjournal.com"
continued='hello@carryjournal\.com([A-Za-z0-9-]|[^[:cntrl:][:print:]]|\.([A-Za-z0-9]|[^[:cntrl:][:print:]])|@|"@)'
quoted='"(\\"|[^"]){0,40}hello@carryjournal\.com(\\"|[^"]){0,40}"@(\[[^]]{1,128}]|([A-Za-z0-9]|[^[:cntrl:][:print:]])([A-Za-z0-9-]|[^[:cntrl:][:print:]])*\.([A-Za-z0-9]|[^[:cntrl:][:print:]]))'
# Discover encoded separator spans without changing the bytes used to match a local part. The deploy gate reads
# JavaScript escapes, percent escapes and HTML references in that order, up to three rounds. Only characters
# that can spell those tokens matter here, so decode the runs that could contain a separator. Perl keeps the
# byte offsets through decoding and preserves NULs in metadata.
with_encoded_addresses() {
  LC_ALL=C perl -MIO::Handle -e '
    my ($mode, $local_part, $domain, $continued, $quoted) = @ARGV;

    sub decode {
      my ($text, $starts, $ends, $token, $value) = @_;
      my ($out, $copied) = ("", 0);
      my (@starts, @ends);
      while ($$text =~ /$token/g) {
        my ($start, $end, $body) = ($-[0], $+[0], $1);
        my $replacement = $value->($body);
        $out .= substr($$text, $copied, $start - $copied) . $replacement;
        push @starts, @$starts[$copied .. $start - 1];
        push @ends, @$ends[$copied .. $start - 1];
        if (length $replacement) {
          push @starts, $starts->[$start];
          push @ends, $ends->[$end - 1];
        }
        $copied = $end;
      }
      return unless $copied;
      $$text = $out . substr($$text, $copied);
      @$starts = (@starts, @$starts[$copied .. $#$starts]);
      @$ends = (@ends, @$ends[$copied .. $#$ends]);
    }

    sub character {
      my ($code) = @_;
      return "" if $code > 0x10ffff;
      return $code < 128 ? chr($code) : "\x80";
    }

    sub separator_spans {
      my ($line) = @_;
      my @spans;
      my $hex = sub { character(hex($_[0])) };
      my $dec = sub { character(0 + $_[0]) };
      my %named = (amp => "&", AMP => "&", num => "#", percnt => "%", semi => ";", bsol => "\\",
                   sol => "/", commat => "@");
      while ($line =~ m{[%&\\][A-Za-z0-9%&\\;#{}\/]*}g) {
        my ($text, $offset) = ($&, $-[0]);
        next unless $text =~ m{(?:%[0-9a-fA-F]{2}|\\[ux/]|&(?:\#|[A-Za-z][A-Za-z0-9]*;))};
        my @starts = $offset .. $offset + length($text) - 1;
        my @ends = map { $_ + 1 } @starts;
        for (1 .. 3) {
          my $before = $text;
          decode(\$text, \@starts, \@ends, qr/\\u\{0*([0-9a-fA-F]{1,6})\}/, $hex);
          decode(\$text, \@starts, \@ends, qr/\\u([0-9a-fA-F]{4})/, $hex);
          decode(\$text, \@starts, \@ends, qr/\\x([0-9a-fA-F]{2})/, $hex);
          decode(\$text, \@starts, \@ends, qr{\\(/)}, sub { "/" });
          decode(\$text, \@starts, \@ends, qr/%([0-9a-fA-F]{2})/, $hex);
          decode(\$text, \@starts, \@ends, qr/&((?:amp|AMP|num|percnt|semi|bsol|sol|commat));/,
                 sub { $named{$_[0]} });
          decode(\$text, \@starts, \@ends, qr/&#[xX]0*([0-9a-fA-F]{1,6});?/, $hex);
          decode(\$text, \@starts, \@ends, qr/&#0*([0-9]{1,7});?/, $dec);
          last if $text eq $before;
        }
        while ($text =~ /@/g) {
          push @spans, [$starts[$-[0]], $ends[$-[0]]];
        }
      }
      return @spans;
    }

    while (defined(my $line = <STDIN>)) {
      chomp $line;
      my @separators = separator_spans($line);
      my ($structure, $copied) = ("", 0);
      for my $span (@separators) {
        $structure .= substr($line, $copied, $span->[0] - $copied) . "@";
        $copied = $span->[1];
      }
      $structure .= substr($line, $copied);

      if ($mode eq "identity") {
        # Keep the full identity intact apart from the rightmost separator. An inner encoded alias in a
        # complete quoted mailbox has the same meaning as the literal form, even when the outer @ is literal.
        if (@separators && $structure =~ /$quoted/i) {
          print "invalid\n";
        } else {
          if (@separators) {
            my ($start, $end) = @{$separators[-1]};
            substr($line, $start, $end - $start, "@") if $start > rindex($line, "@");
          }
          print "$line\n";
        }
        next;
      }

      print "$line\n";
      next unless @separators;
      # Keep the rest of the domain so grep can choose the longest match and apply the domain allow-list.
      while ($structure =~ /(?:$continued|$quoted)[A-Za-z0-9.-]*/ig) {
        print "$&\n";
      }
      for my $span (@separators) {
        my ($start, $end) = @$span;
        # The last 65 bytes suffice to distinguish the exact alias from a longer local part.
        my $left = substr($line, $start > 65 ? $start - 65 : 0, $start > 65 ? 65 : $start);
        next unless $left =~ /($local_part)\z/;
        my $local = $1;
        pos($line) = $end;
        print "$local\@$1\n" if $line =~ /\G($domain)/igc;
      }
    }
    die "email scan: cannot read input\n" if STDIN->error;
    close STDOUT or die "email scan: cannot write output\n";
  ' "$@" "$local_part" "$domain" "$continued" "$quoted"
}

unallowed() {
  LC_ALL=C sed 's/^/:/' |
    { LC_ALL=C grep -aviE -e "$allowed" || test $? = 1; } | { LC_ALL=C grep -avxF -e ":$alias" || test $? = 1; }
}

# The addresses in standard input that are not allowed, one per line, each after a colon.
addresses() {
  with_encoded_addresses addresses | { LC_ALL=C grep -aoiE -e "$pattern" -e "$continued" -e "$quoted" || test $? = 1; } |
    unallowed
}
check() {
  local hits
  name_hit=0
  content_hit=0
  hits=$(printf '%s\n' "$2" | addresses)
  if [ -n "$hits" ]; then name_hit=1; fi
  # A gitlink names a commit, and package integrity hashes in bun.lock are outside the email scan.
  if [ "$3" = 160000 ] || [ "$2" = bun.lock ]; then return 0; fi
  # Metadata in images and fonts can contain an address even when Git treats the blob as binary.
  git cat-file blob "$1" > "$work/blob"
  hits=$(addresses < "$work/blob")
  if [ -n "$hits" ]; then content_hit=1; fi
}
# Every added blob, including a merge result that differs from all parents. The caller chooses how to report hits.
scan_added() {
  local commit meta path fields k mode blob
  git rev-list "$@" > "$work/commits"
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
      if [ "$name_hit" = 1 ]; then echo "name $blob ${commit:0:12}"; fi
      if [ "$content_hit" = 1 ]; then echo "content $blob ${commit:0:12}"; fi
    done < "$work/added"
  done < "$work/commits"
}
scan_tracked() {
  local record mode blob
  git ls-files -s -z > "$work/tracked"
  while IFS= read -r -d '' record; do
    read -r mode blob _ <<< "${record%%$'\t'*}"
    check "$blob" "${record#*$'\t'}" "$mode"
    if [ "$name_hit" = 1 ]; then echo "name $blob"; fi
    if [ "$content_hit" = 1 ]; then echo "content $blob"; fi
  done < "$work/tracked"
}
report_ci() {
  local kind blob content_n=0 content_ids='' names_n=0 names_ids=''
  while read -r kind blob _; do
    case "$kind" in
      content) content_n=$((content_n + 1)); content_ids="$content_ids $blob" ;;
      name) names_n=$((names_n + 1)); names_ids="$names_ids $blob" ;;
    esac
  done < "$work/hits"
  if [ "$content_n" -gt 0 ]; then
    echo "secret scan: email address in the content of $content_n $1; blob ids:$content_ids" >&2
  fi
  if [ "$names_n" -gt 0 ]; then
    echo "secret scan: email address in $names_n $2; blob ids:$names_ids" >&2
  fi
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
  echo "usage: email-scan.sh [ci] | email-scan.sh blobs <tip> [<exclude>...] | email-scan.sh identities | email-scan.sh messages |" \
    "email-scan.sh refs" >&2
  exit 2
}
command=${1-ci}
if [ $# -gt 0 ]; then shift; fi
hits=0
case "$command" in
  ci)
    [ $# -eq 0 ] || usage
    work=$(mktemp -d)
    trap 'rm -rf "$work"' EXIT
    scan_tracked > "$work/hits"
    report_ci 'tracked file(s)' 'tracked file name(s)'
    if [ -s "$work/hits" ]; then hits=1; fi
    event=${EVENT_NAME:-local}
    if [ "$event" != pull_request ]; then
      echo "secret scan: $event: tracked files only"
    else
      base=${BASE_SHA:-}
      if ! [[ "$base" =~ ^[0-9a-f]{40}$ ]] || ! git cat-file -e "$base^{commit}"; then
        echo "secret scan: the pull request's base commit is missing from the checkout" >&2
        exit 1
      fi
      # An address removed by a later commit still counts. History before the base is the owner's to rewrite or accept.
      scan_added "$base..HEAD" > "$work/hits"
      echo "secret scan: pull request: tracked files and the blobs of $(wc -l < "$work/commits" | tr -d ' ') commit(s)"
      report_ci "blob(s) added by this pull request's commits" "file name(s) added by this pull request's commits"
      if [ -s "$work/hits" ]; then hits=1; fi
    fi
    ;;
  identities)
    [ $# -eq 0 ] || usage
    n=0
    while IFS= read -r line || [ -n "$line" ]; do
      n=$((n + 1))
      # Git supplies a whole address. Check the whole line, since even a domain without a dot can be an address.
      left=$(printf '%s\n' "$line" | with_encoded_addresses identity | unallowed)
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
    scan_added "$tip" --not ${1+"$@"} > "$work/hits"
    cat "$work/hits"
    if [ -s "$work/hits" ]; then hits=1; fi
    ;;
  *) usage ;;
esac
[ "$hits" -eq 0 ] || exit 1
