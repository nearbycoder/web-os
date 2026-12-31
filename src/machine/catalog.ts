// Recipes that fetch files outside the package repositories, or start an
// internet client with no offline workload. Users can opt into a trusted
// Wisp server or use their own tailnet exit node for the guest.
export const requiresInternet=new Set([
  "claude","fx","fx-local","llama","ollama","opencode","ladybird","opera",
  "steam","k3s","ubuntu","docker","dos","filmcraft","radio","bun","zed","nitro",
])
export const featureIds=["l3afpad","firefox","foot","htop","python","nano","galculator","thunar","nvim","node","mc","sqlite","git","tmux","nginx","jq","puzzles"]
