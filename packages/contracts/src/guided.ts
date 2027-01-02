// An author can propose one section. The wire shape deliberately has no place for
// engine commands, provider configuration, approval tokens or publication flags.
import { z } from 'zod';

const words=(n:number)=>z.string().trim().max(n).refine(x=>!x.includes('@{'));
const name=words(80).min(1);
const note=words(2000);
const date=z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
export const CreativeBrief=z.strictObject({
    premise:note.min(1), tone:note, world:note, cast:note, boundaries:note, mechanics:note, opening:note,
});
export type CreativeBrief=z.infer<typeof CreativeBrief>;
export const DraftSections=z.strictObject({
    synopsis:z.strictObject({title:words(120).min(1),description:note.min(1),guidance:note}),
    world:z.strictObject({title:name,places:z.array(z.strictObject({
        name,x:z.int().min(-1000).max(1000),y:z.int().min(-1000).max(1000),
    })).min(1).max(60)}),
    cast:z.strictObject({people:z.array(z.strictObject({
        name,role:name,pronouns:words(30),looks:note,about:note,manner:words(1000),
    })).min(1).max(24)}),
    mechanics:z.strictObject({
        items:z.array(z.strictObject({name,owner:name,worn:z.boolean()})).max(100),
        accounts:z.array(z.strictObject({name,cents:z.int().min(0).max(1000000000)})).max(16),
        reminders:z.array(z.strictObject({title:name,at:date})).max(32),
    }),
    opening:z.strictObject({text:z.string().min(1).max(12000).refine(x=>!!x.trim()&&!x.includes('@{'))}),
});
export type DraftSections=z.infer<typeof DraftSections>;
export type DraftSection=keyof DraftSections;
const author=z.strictObject({author:words(120).min(1),rights:words(120).min(1),at:date,timezone:name});
export type DraftAuthor=z.infer<typeof author>;
export const GuidedRequest=z.discriminatedUnion('action',[
    z.strictObject({action:z.literal('generate'),section:DraftSections.keyof(),locked:z.array(DraftSections.keyof()).max(5),
        brief:CreativeBrief,at:date,draft:DraftSections.partial()}),
    z.strictObject({action:z.literal('rehearse'),author,brief:CreativeBrief,draft:DraftSections}),
]);
export type GuidedResult={proposal?:Partial<DraftSections>;payload?:unknown;summary?:string;approval?:string;error?:string};
