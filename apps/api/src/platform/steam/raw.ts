import { z } from 'zod';

// The part of the JSON of the Steam that the adapter reads, and nothing else. Every field is
// optional on purpose: the Steam leaves out what is empty, and a missing field is no reason to
// refuse a whole page. What the adapter needs is checked when it builds the answer.
export const RawItem = z.object({
  publishedfileid: z.string(),
  // 1 is "ok"; 9 and others say the item does not exist for this key.
  result: z.number().optional(),
  title: z.string().optional(),
  short_description: z.string().optional(),
  file_description: z.string().optional(),
  preview_url: z.string().optional(),
  subscriptions: z.number().optional(),
  time_updated: z.number().optional(),
  tags: z.array(z.object({ tag: z.string() })).optional(),
  children: z.array(z.object({ publishedfileid: z.string() })).optional(),
  consumer_appid: z.number().optional(),
  // 0 is a normal item, 2 is a collection.
  file_type: z.number().optional(),
  banned: z.boolean().optional(),
  // 0 is public.
  visibility: z.number().optional(),
});
export type RawItem = z.infer<typeof RawItem>;

export const RawQueryResponse = z.object({
  response: z.object({
    total: z.number().optional(),
    publishedfiledetails: z.array(RawItem).optional(),
  }),
});

export const RawDetailsResponse = z.object({
  response: z.object({ publishedfiledetails: z.array(RawItem).optional() }),
});
