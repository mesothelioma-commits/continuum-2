"""P06: record in registers/operations.csv which v2 command now does each legacy operation, and how it is proved.

Usage: python -I tools/p06/register.py          check: the register says what this file says (exit 1 if not)
       python -I tools/p06/register.py --write  rewrite the rows this file covers (no rows are added or removed)

A row is marked parity-verified only if the operation's parity family exercises it at least once accepted and at least
once refused in parity/<family>.json, with the legacy outcome recorded in fixtures/parity/<family>.json (the v2 side is
compared step by step, and replayed, by packages/modules/test/parity.test.ts). Deliberate differences are the steps
that carry "differs"; they are listed in the decision column.
"""
import csv, io, json, sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MODEL = {'yes': 'model may propose it (as v1)', 'no': 'never from the model (as v1): player, rules or engine only'}
# legacy op: (module@version, v2 command, model, family)
MAP = {
    'place.add': ('place@1.2.0', 'place.create', 'yes', 'geography'),
    'place.set': ('place@1.2.0', 'place.update', 'yes', 'geography'),
    'place.remove': ('place@1.2.0', 'place.remove', 'no', 'geography'),
    'door.set': ('place@1.2.0', 'place.door', 'yes', 'geography'),
    'map.set': ('place@1.2.0', 'place.map', 'no', 'geography'),
    'scene.set': ('scene@1.0.0', 'scene.set', 'yes', 'spatial'),
    'pos.set': ('posture@1.0.0', 'posture.set', 'yes', 'spatial'),
    'item.add': ('item@2.0.0', 'item.create', 'yes', 'inventory'),
    'item.move': ('item@2.0.0', 'item.move', 'yes', 'inventory'),
    'item.set': ('item@2.0.0', 'item.update', 'yes', 'inventory'),
    'item.lend': ('item@2.0.0', 'item.lend', 'yes', 'inventory'),
    'item.return': ('item@2.0.0', 'item.return', 'yes', 'inventory'),
    'item.split': ('item@2.0.0', 'item.split', 'yes', 'inventory'),
    'item.merge': ('item@2.0.0', 'item.merge', 'yes', 'inventory'),
    'item.remove': ('item@2.0.0', 'item.remove', 'yes', 'inventory'),
    'wear.set': ('clothing@1.0.0', 'clothing.wear', 'yes', 'clothing'),
    'wear.off': ('clothing@1.0.0', 'clothing.strip', 'yes', 'clothing'),
    'outfit.prefer': ('clothing@1.0.0', 'clothing.prefer', 'no', 'clothing'),
    'outfit.config': ('clothing@1.0.0', 'clothing.config', 'no', 'clothing'),
    'outfit.pick': ('clothing@1.0.0', 'clothing.pick', 'no', 'clothing'),
    'outfit.tried': ('clothing@1.0.0', 'clothing.tried', 'no', 'clothing'),
    'outfit.shown': ('clothing@1.0.0', 'clothing.shown', 'yes', 'clothing'),
    # P06.2
    'clock.advance': ('clock@2.0.0', 'clock.advance', 'yes', 'time'),
    'clock.set': ('clock@2.0.0', 'clock.set', 'yes', 'time'),
    'clock.pause': ('clock@2.0.0', 'clock.pause', 'no', 'time'),
    'event.add': ('schedule@1.0.0', 'schedule.add', 'yes', 'time'),
    'event.set': ('schedule@1.0.0', 'schedule.update', 'yes', 'time'),
    'timer.start': ('timer@1.0.0', 'timer.start', 'yes', 'time'),
    'timer.stop': ('timer@1.0.0', 'timer.stop', 'yes', 'time'),
    'await.add': ('await@1.0.0', 'await.add', 'yes', 'waiting'),
    'await.done': ('await@1.0.0', 'await.done', 'yes', 'waiting'),
    'calendar.add': ('calendar@1.0.0', 'calendar.add', 'yes', 'calendar'),
    'calendar.set': ('calendar@1.0.0', 'calendar.update', 'yes', 'calendar'),
    'climate.set': ('environment@1.0.0', 'environment.climate', 'no', 'calendar'),
    'weather.set': ('environment@1.0.0', 'environment.weather', 'yes', 'environment'),
    'light.set': ('environment@1.0.0', 'environment.light', 'yes', 'environment'),
    'fact.add': ('knowledge@1.0.0', 'knowledge.add', 'yes', 'knowledge'),
    'fact.reveal': ('knowledge@1.0.0', 'knowledge.reveal', 'yes', 'knowledge'),
    'fact.set': ('knowledge@1.0.0', 'knowledge.update', 'no', 'knowledge'),
    'fact.remove': ('knowledge@1.0.0', 'knowledge.remove', 'no', 'knowledge'),
    'fact.change': ('knowledge@1.0.0', 'knowledge.change', 'yes', 'knowledge'),
    'belief.set': ('knowledge@1.0.0', 'knowledge.believe', 'yes', 'knowledge'),
    'belief.drop': ('knowledge@1.0.0', 'knowledge.drop', 'yes', 'knowledge'),
    'belief.confirm': ('knowledge@1.0.0', 'knowledge.confirm', 'yes', 'knowledge'),
    'privacy.set': ('privacy@1.0.0', 'privacy.set', 'yes', 'knowledge'),
    'memory.add': ('memory@1.0.0', 'memory.add', 'yes', 'memory'),
    'memory.set': ('memory@1.0.0', 'memory.update', 'no', 'memory'),
    'memory.remove': ('memory@1.0.0', 'memory.remove', 'no', 'memory'),
    'memory.policy': ('memory@1.0.0', 'memory.policy', 'no', 'memory'),
    'rel.set': ('relation@1.0.0', 'relation.set', 'yes', 'relationships'),
    'rel.add': ('relation@1.0.0', 'relation.add', 'yes', 'relationships'),
    'rel.status': ('relation@1.0.0', 'relation.status', 'yes', 'relationships'),
    'rel.keep': ('relation@1.0.0', 'relation.keep', 'yes', 'relationships'),
    'milestone.config': ('relation@1.0.0', 'relation.track', 'no', 'relationships'),
    'milestone.add': ('relation@1.0.0', 'relation.first', 'yes', 'relationships'),
    'milestone.remove': ('relation@1.0.0', 'relation.unfirst', 'no', 'relationships'),
    'love.config': ('love@1.0.0', 'love.config', 'no', 'relationships'),
    'love.set': ('love@1.0.0', 'love.set', 'no', 'relationships'),
    'deal.propose': ('consent@1.0.0', 'consent.propose', 'yes', 'consent'),
    'deal.respond': ('consent@1.0.0', 'consent.respond', 'yes', 'consent'),
    'deal.withdraw': ('consent@1.0.0', 'consent.withdraw', 'yes', 'consent'),
    'deal.terms': ('consent@1.0.0', 'consent.terms', 'yes', 'consent'),
    'deal.close': ('consent@1.0.0', 'consent.close', 'yes', 'consent'),
    'deal.reopen': ('consent@1.0.0', 'consent.reopen', 'no', 'consent'),
    'limit.set': ('consent@1.0.0', 'consent.limit', 'yes', 'consent'),
    'limit.remove': ('consent@1.0.0', 'consent.unlimit', 'no', 'consent'),
    'stance.set': ('consent@1.0.0', 'consent.stance', 'no', 'consent'),
    'stance.shift': ('consent@1.0.0', 'consent.shift', 'yes', 'consent'),
    'push.record': ('consent@1.0.0', 'consent.push', 'yes', 'consent'),
    'permit.add': ('consent@1.0.0', 'consent.permit', 'yes', 'consent'),
    'permit.use': ('consent@1.0.0', 'consent.use', 'yes', 'consent'),
    'permit.end': ('consent@1.0.0', 'consent.revoke', 'yes', 'consent'),
    'text.add': ('text@1.0.0', 'text.add', 'yes', 'texting'),
    'text.read': ('text@1.0.0', 'text.read', 'yes', 'texting'),
    'meter.define': ('meter@1.0.0', 'meter.define', 'no', 'body'),
    'meter.add': ('meter@1.0.0', 'meter.add', 'yes', 'body'),
    'meter.set': ('meter@1.0.0', 'meter.set', 'yes', 'body'),
    'upkeep.config': ('meter@1.0.0', 'meter.upkeep', 'no', 'body'),
    'mark.add': ('mark@1.0.0', 'mark.add', 'yes', 'body'),
    'mark.clear': ('mark@1.0.0', 'mark.clear', 'yes', 'body'),
    'cycle.set': ('cycle@1.0.0', 'cycle.set', 'no', 'body'),
    'cycle.start': ('cycle@1.0.0', 'cycle.start', 'yes', 'body'),
    'fluid.set': ('fluid@1.0.0', 'fluid.set', 'no', 'fluids'),
    'fluid.release': ('fluid@1.0.0', 'fluid.release', 'yes', 'fluids'),
    'body.set': ('physique@1.0.0', 'physique.measure', 'no', 'intimacy'),
    'anatomy.set': ('physique@1.0.0', 'physique.anatomy', 'no', 'intimacy'),
    'physical.config': ('physique@1.0.0', 'physique.config', 'no', 'intimacy'),
    'contact.set': ('touch@1.0.0', 'touch.set', 'yes', 'intimacy'),
    'contact.end': ('touch@1.0.0', 'touch.end', 'yes', 'intimacy'),
    'act.set': ('touch@1.0.0', 'touch.act', 'yes', 'intimacy'),
    'act.end': ('touch@1.0.0', 'touch.stop', 'yes', 'intimacy'),
    'bed.config': ('bed@1.0.0', 'bed.config', 'no', 'intimacy'),
    'bed.profile': ('bed@1.0.0', 'bed.profile', 'no', 'intimacy'),
    'bed.reveal': ('bed@1.0.0', 'bed.reveal', 'no', 'intimacy'),
    'substance.define': ('substance@1.0.0', 'substance.define', 'no', 'substances'),
    'substance.use': ('substance@1.0.0', 'substance.use', 'yes', 'substances'),
    'substance.stock': ('substance@1.0.0', 'substance.stock', 'yes', 'substances'),
    'substance.set': ('substance@1.0.0', 'substance.set', 'no', 'substances'),
    'substance.config': ('substance@1.0.0', 'substance.config', 'no', 'substances'),
    'substance.profile': ('substance@1.0.0', 'substance.profile', 'no', 'substances'),
    # P06.3
    'account.add': ('money@1.0.0', 'money.account', 'no', 'money'),
    'account.set': ('money@1.0.0', 'money.update', 'no', 'money'),
    'money.tx': ('money@1.0.0', 'money.pay', 'yes', 'money'),
    'debt.set': ('money@1.0.0', 'money.debt', 'yes', 'money'),
    'debt.remove': ('money@1.0.0', 'money.removeDebt', 'no', 'money'),
    'money.split': ('money@1.0.0', 'money.split', 'no', 'money'),
    'account.grow': ('money@1.0.0', 'money.grow', 'no', 'money'),
    'bill.set': ('money@1.0.0', 'money.bill', 'no', 'money'),
    'job.add': ('work@1.0.0', 'work.add', 'yes', 'work'),
    'job.set': ('work@1.0.0', 'work.update', 'yes', 'work'),
    'job.take': ('work@1.0.0', 'work.take', 'yes', 'work'),
    'job.leave': ('work@1.0.0', 'work.leave', 'yes', 'work'),
    'job.shift': ('work@1.0.0', 'work.shift', 'yes', 'work'),
    'price.set': ('prices@1.0.0', 'prices.set', 'yes', 'prices'),
    'venue.offer': ('prices@1.0.0', 'prices.offer', 'yes', 'prices'),
    'venue.set': ('prices@1.0.0', 'prices.level', 'yes', 'prices'),
    'order.add': ('order@1.0.0', 'order.add', 'yes', 'orders'),
    'order.set': ('order@1.0.0', 'order.update', 'yes', 'orders'),
    'business.add': ('business@1.0.0', 'business.add', 'yes', 'businesses'),
    'business.set': ('business@1.0.0', 'business.update', 'yes', 'businesses'),
    'business.tag': ('media@1.0.0', 'media.tag', 'yes', 'services'),
    'service.list': ('media@1.0.0', 'media.serviceList', 'no', 'services'),
    'service.use': ('media@1.0.0', 'media.use', 'yes', 'services'),
    'service.reply': ('media@1.0.0', 'media.serviceReply', 'no', 'services'),
    'business.buy': ('business@1.0.0', 'business.buy', 'yes', 'businesses'),
    'gear.define': ('gear@1.0.0', 'gear.define', 'no', 'gear'),
    'gear.fit': ('gear@1.0.0', 'gear.fit', 'no', 'gear'),
    'gear.set': ('gear@1.0.0', 'gear.update', 'yes', 'gear'),
    'gear.fill': ('gear@1.0.0', 'gear.fill', 'yes', 'gear'),
    'gear.service': ('gear@1.0.0', 'gear.service', 'yes', 'gear'),
    'gear.use': ('gear@1.0.0', 'gear.use', 'yes', 'gear'),
    'char.add': ('actor@1.1.0', 'actor.create', 'yes', 'characters'),
    'char.set': ('person@1.0.0', 'person.set', 'yes', 'characters'),
    'char.move': ('place@1.2.1', 'place.move', 'yes', 'characters'),
    'char.profile': ('person@1.0.0', 'person.profile', 'no', 'characters'),
    'char.remove': ('person@1.0.0', 'person.remove', 'no', 'characters'),
    'rule.set': ('rules@1.0.0', 'rules.enable', 'no', 'rules'),
    'capacity.set': ('rules@1.0.0', 'rules.capacity', 'no', 'rules'),
    'macro': ('rules@1.0.0', 'rules.happen', 'yes', 'rules'),
    'voice.set': ('voice@1.0.0', 'voice.set', 'no', 'words'),
    'voice.tic': ('voice@1.0.0', 'voice.tic', 'no', 'words'),
    'narration.set': ('voice@1.0.0', 'voice.narration', 'no', 'words'),
    'notes.set': ('notes@1.0.0', 'notes.set', 'no', 'words'),
    'game.hand': ('game@1.0.0', 'game.hand', 'no', 'words'),
    'skill.set': ('skill@1.0.0', 'skill.set', 'no', 'skills'),
    'skill.practice': ('skill@1.0.0', 'skill.practice', 'yes', 'skills'),
    'task.define': ('skill@1.0.0', 'skill.defineTask', 'no', 'skills'),
    'task.do': ('skill@1.0.0', 'skill.task', 'yes', 'skills'),
    'habit.set': ('habit@1.0.0', 'habit.set', 'no', 'skills'),
    'habit.done': ('habit@1.0.0', 'habit.done', 'yes', 'skills'),
    'resident.add': ('resident@1.0.0', 'resident.add', 'yes', 'residents'),
    'resident.set': ('resident@1.0.0', 'resident.update', 'yes', 'residents'),
    'resident.note': ('resident@1.0.0', 'resident.note', 'yes', 'residents'),
    'population.set': ('resident@1.0.0', 'resident.population', 'no', 'residents'),
    'population.meet': ('resident@1.0.0', 'resident.meet', 'no', 'residents'),
    'trait.set': ('trait@1.0.0', 'trait.set', 'yes', 'personality'),
    'trait.remove': ('trait@1.0.0', 'trait.remove', 'no', 'personality'),
    'trait.core': ('trait@1.0.0', 'trait.core', 'no', 'personality'),
    'trait.rules': ('trait@1.0.0', 'trait.rules', 'no', 'personality'),
    'trait.evidence': ('trait@1.0.0', 'trait.evidence', 'yes', 'personality'),
    'drive.set': ('trait@1.0.0', 'trait.drive', 'no', 'personality'),
    'drive.shift': ('trait@1.0.0', 'trait.shift', 'yes', 'personality'),
    'goal.set': ('goal@1.0.0', 'goal.set', 'yes', 'goals'),
    'offscreen.add': ('goal@1.0.0', 'goal.offscreen', 'no', 'goals'),
    'offscreen.reveal': ('goal@1.0.0', 'goal.reveal', 'yes', 'goals'),
    'npc.config': ('profile@1.0.0', 'profile.npcConfig', 'no', 'profiles'),
    'npc.profile': ('profile@1.0.0', 'profile.npc', 'no', 'profiles'),
    'npc.tried': ('profile@1.0.0', 'profile.npcTried', 'no', 'profiles'),
    'person.config': ('profile@1.0.0', 'profile.peopleConfig', 'no', 'profiles'),
    'person.set': ('profile@1.0.0', 'profile.person', 'no', 'profiles'),
    'person.tried': ('profile@1.0.0', 'profile.personTried', 'no', 'profiles'),
    'persona.config': ('profile@1.0.0', 'profile.personaConfig', 'no', 'profiles'),
    'persona.set': ('profile@1.0.0', 'profile.persona', 'no', 'profiles'),
    'persona.tried': ('profile@1.0.0', 'profile.personaTried', 'no', 'profiles'),
    'persona.suggest': ('profile@1.0.0', 'profile.suggest', 'yes', 'profiles'),
    'persona.answer': ('profile@1.0.0', 'profile.answer', 'no', 'profiles'),
    'thread.add': ('story@1.0.0', 'story.thread', 'yes', 'stories'),
    'thread.set': ('story@1.0.0', 'story.update', 'yes', 'stories'),
    'slip.add': ('story@1.0.0', 'story.slip', 'yes', 'stories'),
    'city.event': ('city@1.0.0', 'city.event', 'yes', 'world'),
    'news.add': ('city@1.0.0', 'city.news', 'yes', 'world'),
    'world.claim': ('city@1.0.0', 'city.claim', 'yes', 'world'),
    'citylife.start': ('city@1.0.0', 'city.life', 'no', 'world'),
    'travel.map': ('travel@1.0.0', 'travel.map', 'no', 'travel'),
    'travel': ('travel@1.0.0', 'travel.go', 'yes', 'travel'),
    'plan.set': ('floorplan@1.0.0', 'floorplan.set', 'no', 'plans'),
    'encounter.config': ('encounter@1.0.0', 'encounter.config', 'no', 'encounters'),
    'encounter.end': ('encounter@1.0.0', 'encounter.end', 'no', 'encounters'),
    'outlet.add': ('media@1.0.0', 'media.outlet', 'no', 'outlets'),
    'outlet.set': ('media@1.0.0', 'media.outletUpdate', 'yes', 'outlets'),
    'outlet.metric': ('media@1.0.0', 'media.metric', 'yes', 'outlets'),
    'outlet.payout': ('media@1.0.0', 'media.payout', 'yes', 'outlets'),
    'project.add': ('media@1.0.0', 'media.project', 'yes', 'outlets'),
    'project.set': ('media@1.0.0', 'media.projectUpdate', 'yes', 'outlets'),
    'project.asset': ('media@1.0.0', 'media.asset', 'yes', 'outlets'),
    'project.record': ('media@1.0.0', 'media.record', 'yes', 'outlets'),
    'project.release': ('media@1.0.0', 'media.release', 'yes', 'outlets'),
    'sale.record': ('media@1.0.0', 'media.sale', 'yes', 'outlets'),
    'media.add': ('media@1.0.0', 'media.add', 'yes', 'gallery'),
    'media.set': ('media@1.0.0', 'media.update', 'yes', 'gallery'),
    'media.copy': ('media@1.0.0', 'media.copy', 'yes', 'gallery'),
    'media.send': ('media@1.0.0', 'media.send', 'yes', 'gallery'),
    'media.upload': ('media@1.0.0', 'media.upload', 'yes', 'gallery'),
    'media.delete': ('media@1.0.0', 'media.delete', 'yes', 'gallery'),
    'audience.config': ('media@1.0.0', 'media.audience', 'no', 'audience'),
    'project.quality': ('media@1.0.0', 'media.quality', 'yes', 'audience'),
    'kit.set': ('media@1.0.0', 'media.kit', 'no', 'audience'),
    'camera.set': ('media@1.0.0', 'media.camera', 'yes', 'cameras'),
    'marketing.config': ('media@1.0.0', 'media.marketing', 'no', 'marketing'),
    'promo.run': ('media@1.0.0', 'media.promo', 'yes', 'marketing'),
    'social.join': ('media@1.0.0', 'media.social', 'yes', 'marketing'),
    'social.set': ('media@1.0.0', 'media.socialUpdate', 'yes', 'marketing'),
    'social.leave': ('media@1.0.0', 'media.socialLeave', 'yes', 'marketing'),
    'ads.set': ('media@1.0.0', 'media.ads', 'yes', 'marketing'),
    'ad.run': ('media@1.0.0', 'media.ad', 'yes', 'marketing'),
    'fans.config': ('media@1.0.0', 'media.fans', 'no', 'fans'),
    'fans.read': ('media@1.0.0', 'media.fansRead', 'yes', 'fans'),
    'comment.add': ('media@1.0.0', 'media.comment', 'yes', 'fans'),
    'fan.rename': ('media@1.0.0', 'media.fanRename', 'no', 'fans'),
    'message.add': ('media@1.0.0', 'media.message', 'yes', 'fans'),
    'fans.focus': ('media@1.0.0', 'media.focus', 'yes', 'fans'),
    'fan.dm': ('media@1.0.0', 'media.dm', 'yes', 'fans'),
    'fan.block': ('media@1.0.0', 'media.block', 'yes', 'fans'),
    'fan.person': ('media@1.0.0', 'media.fanPerson', 'no', 'fans'),
    'fans.draft': ('media@1.0.0', 'media.draft', 'yes', 'fans'),
    'comment.set': ('media@1.0.0', 'media.commentUpdate', 'yes', 'fans'),
    'message.reply': ('media@1.0.0', 'media.reply', 'yes', 'fans'),
    'request.offer': ('media@1.0.0', 'media.offer', 'yes', 'fans'),
    'request.answer': ('media@1.0.0', 'media.answer', 'yes', 'fans'),
    'request.move': ('media@1.0.0', 'media.move', 'no', 'fans'),
    'request.deliver': ('media@1.0.0', 'media.deliver', 'yes', 'fans'),
    'platform.define': ('media@1.0.0', 'media.platform', 'no', 'platforms'),
    'platform.channel': ('media@1.0.0', 'media.channel', 'no', 'platforms'),
    'platform.config': ('media@1.0.0', 'media.platformOptions', 'no', 'platforms'),
    'platform.enable': ('media@1.0.0', 'media.platformsOn', 'no', 'platforms'),
    'tube.browse': ('media@1.0.0', 'media.browse', 'yes', 'platforms'),
    'tube.watch': ('media@1.0.0', 'media.watch', 'yes', 'platforms'),
    'tube.stop': ('media@1.0.0', 'media.watchStop', 'yes', 'platforms'),
    'live.start': ('media@1.0.0', 'media.live', 'yes', 'platforms'),
    'live.end': ('media@1.0.0', 'media.liveEnd', 'yes', 'platforms'),
    'post.plan': ('media@1.0.0', 'media.schedule', 'no', 'postplan'),
    'post.bank': ('media@1.0.0', 'media.bank', 'no', 'postplan'),
    'autopilot.set': ('media@1.0.0', 'media.autopilot', 'no', 'autopilot'),
    'sponsor.add': ('media@1.0.0', 'media.sponsor', 'no', 'sponsors'),
    'sponsor.forgive': ('media@1.0.0', 'media.sponsorForgive', 'no', 'sponsors'),
    'sponsor.offer': ('media@1.0.0', 'media.sponsorOffer', 'no', 'sponsors'),
    'sponsor.accept': ('media@1.0.0', 'media.sponsorAccept', 'yes', 'sponsors'),
    'sponsor.decline': ('media@1.0.0', 'media.sponsorDecline', 'yes', 'sponsors'),
    'sponsor.counter': ('media@1.0.0', 'media.sponsorCounter', 'yes', 'sponsors'),
    'sponsor.deliver': ('media@1.0.0', 'media.sponsorDeliver', 'yes', 'sponsors'),
    'kit.buy': ('media@1.0.0', 'media.buy', 'yes', 'sponsors'),
    'shoot.plan': ('media@1.0.0', 'media.shootPlan', 'yes', 'shoot'),
    'shoot.start': ('media@1.0.0', 'media.shootStart', 'yes', 'shoot'),
    'shoot.beat': ('media@1.0.0', 'media.shootBeat', 'yes', 'shoot'),
    'shoot.mark': ('media@1.0.0', 'media.shootMark', 'no', 'shoot'),
    'shoot.retake': ('media@1.0.0', 'media.shootRetake', 'yes', 'shoot'),
    'shoot.ooc': ('media@1.0.0', 'media.shootOoc', 'no', 'shoot'),
    'shoot.offscript': ('media@1.0.0', 'media.shootOffscript', 'yes', 'shoot'),
    'shoot.wrap': ('media@1.0.0', 'media.shootWrap', 'yes', 'shoot'),
    'shoot.edit': ('media@1.0.0', 'media.shootEdit', 'yes', 'shoot'),
    'shoot.concept': ('media@1.0.0', 'media.shootConcept', 'no', 'shoot'),
    'shoot.scoring': ('media@1.0.0', 'media.shootScoring', 'no', 'shoot'),
    'shoot.drop': ('media@1.0.0', 'media.shootDrop', 'no', 'shoot'),
}
# Behaviour v2 deliberately does differently (also see the "differs" steps): legacy op -> what changed and why.
REDESIGNED = {
    'business.tag': 'a media command: the tag lives with the comment, message or release, and the people it reaches with the media; the business module only counts those who came (business@1.1.0 business.referred: perks unlock, the client gets a text)',
    'service.list': 'the story a listing came from is a field (chat), not v1\'s hidden _chat',
    'place.add': 'v2 ids are the engine\'s (no id field); opening hours are the hours module\'s (hours.set, parity family hours)',
    'place.set': 'opening hours are the hours module\'s (hours.set, parity family hours)',
    'door.set': 'the place is always named (v1 fell back to the scene\'s)',
    'map.set': 'an unknown street kind is refused, not turned into "street"',
    'scene.set': 'an unknown place is refused, not guessed from similar names or made up; a summary is never read for clothing; a campaign setting the stage says carry: false',
    'pos.set': 'a model placing two people together while one is elsewhere is refused with the reason (v1 moved the player)',
    'item.add': 'a name two things share never picks one; a model naming a thing the story has is told to move it (v1 moved it silently); ids are the engine\'s',
    'item.move': 'a name two things share never picks one (v1 guessed by who was near); a model\'s take from beyond the seat\'s reach is refused at once (v1 held it for Review)',
    'clock.advance': 'advancing nought minutes is refused (time cannot stand still)',
    'clock.set': 'the clock never goes before the story began',
    'event.add': 'ids are the engine\'s',
    'timer.start': 'minutes or a wait out of range are refused, not moved into range',
    'await.add': 'the reply time is chosen as in v1 but from v2\'s own record keys; v1\'s signed shift, which put some 8 AM replies before 8, is fixed',
    'calendar.add': 'an unknown place is refused (v1 kept the event with no place)',
    'calendar.set': 'a model naming a new day or hours is refused (v1 ignored them without saying so)',
    'climate.set': 'a chance of rain outside 0 to 1 is refused, not clamped',
    'fact.add': 'a model\'s core tag is refused (v1 dropped it without saying so); ids are the engine\'s',
    'fact.reveal': 'a fact is found by its id or its words (v1: by id only)',
    'belief.set': 'words two beliefs share never pick one',
    'memory.add': 'ids are the engine\'s; a memory is found by its id or its words',
    'rel.status': 'the two people are always named as a pair (between); a since that is not a time is refused',
    'milestone.add': 'a time that is not a time is refused',
    'deal.propose': 'ids are the engine\'s; an agreement is found by its title or "Title [id]"',
    'deal.close': 'a model can never mark a cancelled agreement done (v1 allowed it when the story was replayed); no yes is yet checked against a capacity rule (rules come in P06.4)',
    'stance.set': 'ids are the engine\'s',
    'permit.add': 'ids are the engine\'s',
    'text.add': 'a text over 600 characters is refused, not cut; ids are the engine\'s; a name two people share is refused',
    'meter.define': 'numbers must be numbers (v1 also read "12" as 12)',
    'upkeep.config': 'numbers must be numbers; changing clothes after a night is clothing\'s (see evidence/P06/follow-ups.md)',
    'mark.add': 'ids are the engine\'s; a name two people or things share is refused',
    'cycle.set': 'day1 must be a time; naming a cycle that does not exist is refused (v1 made a new one); ids are the engine\'s',
    'fluid.set': 'numbers must be numbers (v1 also read "12" as 12)',
    'body.set': 'numbers must be numbers (v1 also read "12" as 12)',
    'contact.set': 'two people a model puts in contact while apart are refused with the reason (v1 moved the player); minutes out of 1 to 600 are refused, not moved into range; what touch teaches (felt body facts) is knowledge\'s (evidence/P06/follow-ups.md)',
    'act.set': 'as contact.set; the catalog entry (spec) is checked by its schema',
    'bed.profile': 'a recovery past 240 minutes is refused (v1 set it to 240)',
    'substance.define': 'levels are substance\'s own, not also a meter; numbers must be numbers',
    'substance.set': 'lastUse is kept as a full time (v1 kept the text as typed)',
    'account.add': 'ids are the engine\'s; a name two accounts share is refused wherever it is used (v1 guessed); numbers must be numbers',
    'account.set': '"" clears the owner (v2 takes no nulls)',
    'debt.set': '"" clears the due time or owner and 0 the minimum (v2 takes no nulls); ids are the engine\'s',
    'bill.set': '"" clears the account, debt or owner (v2 takes no nulls); numbers must be numbers; ids are the engine\'s',
    'job.add': 'ids are the engine\'s; pay goes through the money module (money.post), never written by work itself',
    'venue.offer': 'a piece of creator gear on the list (kit: role and grade) belongs to the media modules (P06.4); numbers must be numbers',
    'business.add': 'ids are the engine\'s; an unknown place is refused (v1 left the place empty without a word); the client is the scene\'s player',
    'business.set': '"" clears the handle, client or owner (v2 takes no nulls); knownBy ["all"] for everyone; numbers must be numbers',
    'business.buy': 'pays through the money module; perks unlock from referrals that naming the business to fans brings (P06.4)',
    'gear.define': 'numbers must be numbers (v1 let "abc" through as NaN); a stat needs an id',
    'gear.fit': 'readings the profile does not have are refused (v1 dropped them without a word); wear and repair draws are keyed on a key made from the item\'s name as v1 made item ids',
    'gear.service': 'outcome is good or botched (v1 kept any word); a repair by hand practises the skill meter through the meter module; the rust log is the skills module\'s',
    'resident.add': 'a resident walking into the scene keeps the record\'s looks unless the story writes others in the same answer (v1 kept the record\'s); ids are the engine\'s',
    'thread.add': 'the engine gives the id (v1 took one from the op when free)',
    'world.claim': 'another story\'s claim comes from the engine as role system with from, chat and rank (v1: src world with _campaign, _chat, _rank)',
    'travel': 'a vehicle\'s fuel, odometer and wear go through gear 1.1.0 (gear.drive); a part\'s failure draw is keyed on the destination\'s name as v1 made place ids',
    'encounter.config': 'the roll after each turn is encounter.pass (the engine\'s); a visit\'s key names the venue as v1 made place ids; ids are the engine\'s',
    'outlet.set': 'no settle hour is "" (v1: null); ids are the engine\'s',
    'kit.buy': 'which listed things are creator gear is kept by media (media.kitOffer; v1 kept it on the price list); the item is made through the item module, and the gear joins the kit when it exists',
    'sponsor.offer': 'an offer a sponsor makes on its own names its real reply-by date in its message (v1 named a later one)',
    'autopilot.set': 'a queue item\'s ops are kept as given, to run as v2 operations when the item goes through (the writer that fills and runs the queue is a follow-up)',
    'fan.person': 'the handle is linked to the person in media (fans.people) only; v1 also wrote a fan field on the character',
    'request.deliver': 'a meetup is paid in person through money.credit (shared out by the income split, as v1); the to-dos and plans for the work close through story.update and schedule.update',
    'ad.run': 'an ad is paid by a money.post proposal from the paying account; the balance is checked first, as v1 did',
    'outlet.payout': 'a payout lands through money 1.1.0 (money.credit), shared out at once by an income split as in v1',
    'goal.set': 'the planner that acts on an auto goal off-screen (decide, runGoals) is in goal 1.1.0 (P09.2), at fixed times of the story day; ids are the engine\'s',
    'macro': 'all or nothing: one refused operation refuses the happening (v1 applied what it could); the campaign\'s happenings are v2 operations',
    'rule.set': 'with the rule pass rules.run, one rule at a time, run by the engine after each turn (P07); a rule whose operations are refused is logged by rules.failed',
    'task.do': 'a habit it names is counted by the habit module from skill.tried; gear worn by miles or days by a job is not worn (follow-up)',
    'char.add': 'with person.set for the details, scene.player for the player and place.move for the place; by hand two people may share a name (v1 refused); an unknown place is refused (v1 made one up)',
    'char.set': 'with actor.rename, place.move or place.leave; an unknown place is refused (v1 made one up)',
    'char.move': 'with person.set for what they do and how; an unknown place is refused (v1 made one up)',
    'char.remove': 'positions relative to them end, lendings end (a borrowed thing goes back to its lender), and their place, meters and clothing records go (v1 left dangling references)',
    'order.add': 'ids are the engine\'s; an order is found by its id or its first thing\'s name (v1: by id only); delivered things are made through the item module',
}

# Legacy operations that cannot be refused at all, so their parity has accepted steps only: op -> why.
NEVER_REFUSED = {
    'text.read': 'v1 takes any name (someone named only) and reading nothing is not an error',
    'tube.stop': 'stopping or closing the site when nothing is on is not an error, as in v1 (a model operation that takes no fields)',
}

def coverage():
    seen = defaultdict(lambda: {'ok': 0, 'refused': 0, 'differs': []})
    for f in sorted((ROOT / 'parity').glob('*.json')):
        spec = json.loads(f.read_text(encoding='utf-8'))
        rec = json.loads((ROOT / 'fixtures/parity' / f.name).read_text(encoding='utf-8'))
        for sc, rs in zip(spec['scenarios'], rec['recorded']):
            for st, r in zip(sc['steps'], rs['steps']):
                c = seen[(spec['family'], st['legacy']['op'])]
                c['ok' if r['ok'] else 'refused'] += 1
                if 'differs' in st: c['differs'].append(st['differs'])
    return seen

def followups():
    """P06.5: no unowned behaviour. Every follow-up names its owner's ticket; one still open (in part) names a later phase."""
    import re
    out = []
    for n, line in enumerate((ROOT / 'evidence/P06/follow-ups.md').read_text(encoding='utf-8').split('\n'), 1):
        cells = [c.strip() for c in line.strip().strip('|').split(' | ')]
        if not line.startswith('| ') or len(cells) != 4 or cells[0] in ('Legacy behaviour', '---'): continue
        what, _src, owner, status = cells
        tickets = [int(x) for x in re.findall(r'\bP(\d\d)\b', owner)]
        if not tickets: out.append(f'follow-ups.md line {n}: no ticket named as owner ({what[:50]})')
        elif not re.match(r'(done|dropped: .+|open)', status): out.append(f'follow-ups.md line {n}: status is not done, dropped (with a reason) or open')
        elif 'open' in status and not any(x >= 7 for x in tickets): out.append(f'follow-ups.md line {n}: open, but owned by no later phase ({what[:50]})')
    return out


def main():
    path = ROOT / 'registers/operations.csv'
    raw = path.read_bytes().decode('utf-8')
    rows = list(csv.DictReader(io.StringIO(raw)))
    seen = coverage()
    problems = []
    names = {r['legacyOp'] for r in rows}
    for op_, (mod, cmd, model, fam) in MAP.items():
        if op_ not in names: problems.append(f'{op_}: not in the register'); continue
        c = seen.get((fam, op_))
        if not c or not c['ok'] or (not c['refused'] and op_ not in NEVER_REFUSED): problems.append(f'{op_}: parity/{fam}.json needs an accepted and a refused step (has {dict(c) if c else "none"})')
    for r in rows:
        m = MAP.get(r['legacyOp'])
        if not m: continue
        mod, cmd, model, fam = m
        c = seen.get((fam, r['legacyOp']), {'ok': 0, 'refused': 0, 'differs': []})
        r['targetOp'] = f'{mod}:{cmd}'
        r['module'] = mod.split('@')[0]
        r['modelPermission'] = MODEL[model]
        r['status'] = 'parity-verified'
        r['positiveTest'] = f'parity/{fam}.json ({c["ok"]} accepted steps)'
        r['negativeTest'] = f'parity/{fam}.json ({c["refused"]} refused steps)'
        r['replayTest'] = 'packages/modules/test/parity.test.ts (replay of every scenario)'
        r['decision'] = f'redesigned: {REDESIGNED[r["legacyOp"]]}' if r['legacyOp'] in REDESIGNED else 'preserved'
    out = io.StringIO()
    w = csv.DictWriter(out, fieldnames=list(rows[0].keys()), lineterminator='\n')
    w.writeheader(); w.writerows(rows)
    problems += followups()
    if problems:
        print('\n'.join(problems)); print(f'register: {len(problems)} problems'); return 1
    if '--write' in sys.argv:
        if out.getvalue() != raw: path.write_bytes(out.getvalue().encode('utf-8')); print('wrote registers/operations.csv')
    elif out.getvalue() != raw:
        print('registers/operations.csv differs from tools/p06/register.py: run it with --write and review the diff'); print('register: 1 problem'); return 1
    done = sum(1 for r in rows if r['status'] == 'parity-verified')
    print(f'register: 0 problems; {done} of {len(rows)} legacy operations parity-verified')
    return 0

sys.exit(main())
