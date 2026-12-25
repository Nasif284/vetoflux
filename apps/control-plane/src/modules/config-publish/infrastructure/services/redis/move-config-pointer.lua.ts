export const POINTER_UNREADABLE = "VFPOINTER";
export const BUNDLE_MISSING = "VFBUNDLE";
export const POINTER_NOT_MOVED = 0;

// Versions are compared as text, by length first, because a Lua number loses digits above 2^53.
export const MOVE_CONFIG_POINTER = `
local pointer, bundles = KEYS[1], ARGV[1]
local new = ARGV[2]
local stored = redis.call('HMGET', pointer, 'config_version', 'previous_version')
local current, previous = stored[1], stored[2]
if current then
  if #current > 19 or not string.match(current, '^[1-9]%d*$') then
    return redis.error_reply('${POINTER_UNREADABLE} the stored version is not a number')
  end
  if #current > #new or (#current == #new and current >= new) then
    return ${String(POINTER_NOT_MOVED)}
  end
end
if redis.call('PERSIST', KEYS[2]) == 0 then
  return redis.error_reply('${BUNDLE_MISSING} the new bundle has expired')
end
if previous and previous ~= '' then
  redis.call('DEL', bundles .. previous)
end
if current then
  redis.call('EXPIRE', bundles .. current, ARGV[3])
end
redis.call('HSET', pointer, 'config_version', new, 'previous_version', current or '',
  'bundle_hash', ARGV[4], 'published_at', ARGV[5], 'publication_id', ARGV[6],
  'needs_retry', ARGV[7])
redis.call('PUBLISH', ARGV[8], ARGV[9])
return 1
`;
