import { Container, Graphics } from "pixi.js";
import type { Body, MatchState, SimulationEvent } from "../core/sim/types";
import { Callouts } from "./callouts";
import { Effects } from "./effects";
import { hazardPhase, HazardView } from "./hazard-view";
import { worldView, type WorldView } from "./layout";
import type { LineupEntry } from "./lineup";
import { MapView } from "./map-view";
import { Shake } from "./shake";
import { StickerRig, type Frame } from "./sticker-rig";
import type { StickerSet } from "./stickers";
import { teamColor } from "./theme";

/**
 * The whole picture of one match, as a PixiJS scene in logical stage pixels.
 *
 * It only ever reads: call `observe` after every tick, with the state as the kernel left it, and `draw` for every
 * frame in between. It needs no renderer, so tests play full matches through it in Node.
 */
export class ArenaScene {
  readonly root = new Container();
  readonly callouts = new Callouts();
  readonly view: WorldView;

  private readonly world = new Container();
  private readonly actors = new Container({ sortableChildren: true });
  private readonly map: MapView;
  private readonly hazards: HazardView[];
  private readonly effects: Effects;
  private readonly rigs = new Map<number, StickerRig>();
  private readonly shake = new Shake();
  private time = 0;

  constructor(
    state: MatchState,
    private readonly lineup: readonly LineupEntry[],
    private readonly stickers: ReadonlyMap<string, StickerSet>,
  ) {
    const { arena } = state;
    this.view = worldView(arena);
    const { unit } = this.view;
    this.map = new MapView(state, unit);
    this.effects = new Effects(unit);
    this.hazards = state.hazards.map((hazard) => new HazardView(hazard, unit));

    const clip = new Graphics().rect(-arena.halfW * unit, -arena.halfH * unit, 2 * arena.halfW * unit, 2 * arena.halfH * unit).fill("#FFFFFF");
    const ground = new Container();
    ground.addChild(this.map.ground, ...this.hazards.map(({ floor }) => floor), this.effects.ground);
    ground.mask = clip;
    this.map.ring.mask = clip;
    for (const { actor } of this.hazards) {
      actor.mask = clip;
      this.actors.addChild(actor);
    }
    this.world.addChild(MapView.curb(arena, unit), clip, ground, this.map.solids, this.actors, this.map.ring, this.effects.air);
    this.root.addChild(this.world);
    for (const body of state.bodies) this.enter(body, state);
  }

  private enter(body: Body, state: MatchState): void {
    const owner = this.lineup.find(({ entityId }) => entityId === body.ownerId);
    const stickers = owner && this.stickers.get(owner.fighter.id);
    if (!stickers) throw new Error(`No stickers for the owner of entity ${body.entityId}`);
    const ownerTags = body.summon ? owner.fighter.tags : null;
    const rig = new StickerRig(body, stickers, teamColor(body.teamId), this.view.unit, ownerTags);
    this.rigs.set(body.entityId, rig);
    this.actors.addChild(rig.view);
    if (state.tick > 0) rig.kick(-3);
  }

  private leave(entityId: number): void {
    this.rigs.get(entityId)?.view.destroy({ children: true });
    this.rigs.delete(entityId);
  }

  /** Take in the tick that has just been played. */
  observe(state: MatchState): void {
    for (const body of state.bodies) {
      if (!this.rigs.has(body.entityId)) this.enter(body, state);
      this.rigs.get(body.entityId)!.observe(body, state.tick);
    }
    for (const event of state.events) this.react(event, state);
    this.map.observe(state);
  }

  private react(event: SimulationEvent, state: MatchState): void {
    this.effects.react(event, state, this.rigs);
    this.callouts.react(event, state, (entityId) => this.rigs.get(entityId) ?? null);
    const { abilities } = state.registry;

    switch (event.type) {
      case "KO": {
        const rig = this.rigs.get(event.entityId);
        this.shake.add(rig?.isFighter ? 0.75 : 0.15);
        if (rig?.isFighter) rig.fall();
        else this.leave(event.entityId);
        return;
      }
      case "EXPIRE":
        return this.leave(event.entityId);
      case "BODY_COLLISION":
        for (const id of event.entityIds) this.rigs.get(id)?.kick(Math.min(3.5, event.speed * 0.4));
        return;
      case "HAZARD_STAGE":
        if (event.stage === "active") this.shake.add(0.45);
        return;
      case "MATCH_END":
        for (const rig of this.rigs.values()) rig.finish(rig.teamId === event.winnerTeamId);
        return;
      case "WALL_SLAM":
        this.shake.add(Math.min(0.6, 0.3 + event.damage * 0.012));
        break;
      case "ABILITY_TELEGRAPH":
        if (event.cinematic) this.shake.add(0.35);
        break;
    }
    if ("entityId" in event) this.rigs.get(event.entityId)?.react(event, abilities);
  }

  draw(frame: Omit<Frame, "time">): void {
    const { alpha, calm, seconds, state } = frame;
    this.time += seconds;
    const { time } = this;
    const { turn, x, y } = this.shake.advance(seconds);
    this.world.position.set(this.view.x + (calm ? 0 : x), this.view.y + (calm ? 0 : y));
    this.world.rotation = calm ? 0 : turn;

    this.map.draw(state, seconds, time);
    for (const [i, hazard] of this.hazards.entries()) hazard.draw(hazardPhase(state.hazards[i]!, state.tick, alpha), time, calm);
    const bodies = new Map(state.bodies.map((body) => [body.entityId, body]));
    for (const [id, rig] of this.rigs) {
      if (!rig.draw({ ...frame, time }, bodies.get(id) ?? null)) this.leave(id);
    }
    this.effects.draw({ ...frame, time });
    this.callouts.advance(seconds);
  }

  destroy(): void {
    this.root.destroy({ children: true });
  }
}
