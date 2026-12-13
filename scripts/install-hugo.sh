#!/bin/sh
set -eu

version=$1
destination=$2

case "$(uname -s):$(uname -m)" in
  Linux:x86_64) platform=linux-amd64 ;;
  Linux:aarch64|Linux:arm64) platform=linux-arm64 ;;
  *)
    printf '%s\n' 'Install Hugo for your platform and use HUGO=hugo with make serve or make build.' >&2
    exit 1
    ;;
esac

archive="hugo_${version}_${platform}.tar.gz"
release="https://github.com/gohugoio/hugo/releases/download/v${version}"
workdir=$(mktemp -d)
trap 'rm -rf -- "$workdir"' EXIT
curl -fsSL "$release/$archive" -o "$workdir/$archive"
curl -fsSL "$release/hugo_${version}_checksums.txt" -o "$workdir/checksums.txt"
(
  cd "$workdir"
  awk -v file="$archive" '$2 == file' checksums.txt | sha256sum --check -
  tar -xzf "$archive" hugo
)
mkdir -p "$destination"
install -m 755 "$workdir/hugo" "$destination/hugo"
