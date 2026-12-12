# Usage: jq -rs -f apps/api/scripts/openapi-changes.jq <old.json> <new.json>
# Prints each operation and component of the old document that the new document
# changed or removed. No output means that the new document only adds content.
def methods: ["get", "put", "post", "delete", "options", "head", "patch", "trace"];
def operations: with_entries(select(.key as $key | methods | index($key)));
def path_fields: with_entries(select(.key as $key | methods | index($key) | not));
def changed_keys($old; $new):
  [$old | keys[] as $key | select($new[$key] != .[$key]) | $key];
if length != 2 then error("Expected two OpenAPI documents") else . end
| .[0] as $old
| .[1] as $new
| [
    $old.paths
    | keys[] as $path
    | .[$path] as $item
    | ($new.paths[$path] // {}) as $item_new
    # Path-level fields apply to every operation of the path.
    | (if ($item | path_fields) == ($item_new | path_fields) then [] else [$path] end)[]
    , ( $item
        | operations
        | keys[] as $method
        | select($item_new[$method] != .[$method])
        | "\($method) \($path)" )
  ]
  + [
    ($old.components // {})
    | keys[] as $group
    | changed_keys(.[$group]; $new.components[$group])[]
    | "components/\($group)/\(.)"
  ]
  + [
    ["servers", "security"][]
    | . as $key
    | select($old[$key] != $new[$key])
    | "\($key) (document level)"
  ]
| .[]
