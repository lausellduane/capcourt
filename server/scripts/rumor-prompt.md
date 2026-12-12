# The rumor scan

This is the prompt given to Grok, which can read posts on X. Its answer is
saved to a file, or copied, and given to `npm run rumors` in the `server`
folder, which drafts a legal trade for each team named. Nothing is posted:
the drafts are for a person to read.

Run it by hand, or as a scheduled task in the Grok app, as often as every
hour. The prompt looks back a full day however often it runs: an hour is
often empty, and a trade drafted in the last week is not drafted again, so
the overlap costs nothing.

## The prompt

```text
Search X for NBA trade rumors posted in the last 24 hours.

Only count a rumor when a named reporter or a team's beat writer posted it
from their own account: for example Shams Charania, Marc Stein, Jake Fischer,
Chris Haynes, Michael Scotto, Brian Windhorst, or a beat writer for one of
the teams involved. Leave out fan accounts, parody accounts, aggregators
that name no source, and anyone's own trade ideas. If a post only repeats
another reporter, name the original reporter and link the original post.

A rumor counts when it says a specific team is interested in, has asked
about, or is in talks for a specific player on another team. Leave out
trades that have already been completed, free-agent signings, and talk about
draft picks with no player named.

Answer with a JSON list and nothing else: no words before or after it.
Put each field on its own line. Write the link as the plain address, not as
a markdown link. Do not put quotation marks inside a value: write a nickname
with single quotes, as in Brandon 'Scoop B' Robinson.
One entry for each player:

[
  {
    "player": "the player's full name",
    "from": "the team he plays for now",
    "suitors": ["each team reported to want him"],
    "reporter": "the reporter's name",
    "link": "the address of the post, starting with https://",
    "summary": "one sentence saying what was reported, in your own words"
  }
]

If a player has several reporters, use the one who posted first. If you
are not sure a post is real or who wrote it, leave the rumor out. If there
are no rumors that fit, answer with an empty list: []
```

## What to do with the answer

Start the review page in the `server` folder, and open the address it prints:

    npm run rumors:review

Paste Grok's answer into the box at the top and press "Draft trades". Each
draft can be reworded there, opened in X with the text filled in, and marked
as posted or discarded. Check each rumor at its link first. A trade drafted
in the last week is not drafted again.

Under each draft, "Other packages" lists the other ways the trade could be
done, and "Draft picks" lets picks be added to it; either changes the text
and the picture to match.

Once a draft is marked as posted, give it the post's address on X. Each of
the other packages can then be opened as a reply under that post, one to a
reply, with its own text and picture.

The page runs on this computer only, and posts nothing by itself.

Without the page, the same can be done from the terminal: on a Mac, copy the
answer and run `pbpaste | npm run rumors`. The drafts go into the same queue,
and are also written as a page of text whose path it prints. Adding `--all`
redrafts trades from the last week too.

## What can go wrong

- Grok can report a parody account's post as real. The link is there so the
  source can be checked in one tap; a draft with no link deserves more doubt.
- A player or team it names may not be in the league data: a rookie signed
  yesterday, or a misspelling. Those are listed under "Left out" with the
  reason.
- The league data is refreshed once a day, so a trade made this morning may
  not be in it yet. A rumor about a player who has just moved is left out,
  because the data has him on another team.
