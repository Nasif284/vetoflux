export const POINTER_UNREADABLE = "VFPOINTER";
export const POINTER_NOT_MOVED = -1;
export const NO_PREVIOUS_VERSION = "0";

// Versions are compared as text, by length first, because a Lua number loses digits above 2^53.
export const MOVE_CONFIG_POINTER = `
local current = redis.call('HGET', KEYS[1], 'config_version')
local new = ARGV[1]
if current then
  if #current > 19 or not string.match(current, '^[1-9]%d*$') then
    return redis.error_reply('${POINTER_UNREADABLE} the stored version is not a number')
  end
  if #current > #new or (#current == #new and current >= new) then
    return ${String(POINTER_NOT_MOVED)}
  end
end
redis.call('HSET', KEYS[1], 'config_version', new, 'bundle_hash', ARGV[2], 'published_at', ARGV[3])
redis.call('PUBLISH', ARGV[4], ARGV[5])
return current or '${NO_PREVIOUS_VERSION}'
`;
