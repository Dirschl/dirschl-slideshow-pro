#!/bin/bash
set -euo pipefail

case "$(uname -s)-$(uname -m)" in
  Darwin-arm64)
    platform=darwin-arm64
    export MACOSX_DEPLOYMENT_TARGET=11.0
    jobs=$(sysctl -n hw.logicalcpu)
    ;;
  Linux-x86_64)
    platform=linux-x64
    jobs=$(getconf _NPROCESSORS_ONLN)
    ;;
  MINGW64_NT*-x86_64)
    platform=win32-x64
    jobs=${NUMBER_OF_PROCESSORS:-2}
    ;;
  *)
    echo 'Build release media tools on macOS arm64, Linux x64 or MSYS2 MINGW64.' >&2
    exit 1
    ;;
esac

project=$(cd "$(dirname "$0")/.." && pwd)
cache="$project/dist/release-media-tools"
sources="${SLIDESHOW_MEDIA_SOURCE_CACHE:-$cache/sources}"
target="$cache/$platform"
extension=
ffmpeg_options=(--disable-autodetect --disable-debug --disable-doc --disable-ffplay
  --enable-gpl --enable-libx264 --enable-libfreetype --enable-zlib --pkg-config-flags=--static)
if [[ "$platform" == win32-x64 ]]; then
  extension=.exe
  ffmpeg_options+=(--extra-ldflags=-static)
fi
ffmpeg=ffmpeg-5.1.11
freetype=freetype-2.14.3
x264_revision=b35605ace3ddf7c1a5d67a2eb553f034aef41d55
x264_archive=x264-${x264_revision:0:7}.tar.gz
recipe=$(sha256sum "$project/scripts/build-release-media.sh" 2>/dev/null | cut -d' ' -f1) \
  || recipe=$(shasum -a 256 "$project/scripts/build-release-media.sh" | cut -d' ' -f1)
if [[ -f "$target/.recipe" && "$(cat "$target/.recipe")" == "$recipe" &&
      -x "$target/ffmpeg$extension" && -x "$target/ffprobe$extension" && -s "$target/ffmpeg-sources.tar" ]]; then
  echo "Release media tools are current in $target"
  exit 0
fi
mkdir -p "$sources" "$cache"
work=$(mktemp -d "$cache/.build.XXXXXX")
trap 'rm -rf "$work"' EXIT

fetch_source() {
  local url=$1 archive=$2 expected=$3
  if [[ ! -f "$sources/$archive" ]]; then
    curl --fail --silent --show-error --location --max-time 120 --retry 2 "$url" -o "$work/$archive"
    verify_sha "$expected" "$work/$archive"
    mv "$work/$archive" "$sources/$archive"
  fi
  verify_sha "$expected" "$sources/$archive"
}

verify_sha() {
  if command -v sha256sum >/dev/null; then
    printf '%s  %s\n' "$1" "$2" | sha256sum -c -
  else
    printf '%s  %s\n' "$1" "$2" | shasum -a 256 -c -
  fi
}

fetch_source "https://ffmpeg.org/releases/$ffmpeg.tar.xz" "$ffmpeg.tar.xz" \
  e64f1d22416723f672da97db6f962d04e778f1826e46992d7ae10314d09ec999
fetch_source "https://download.savannah.gnu.org/releases/freetype/$freetype.tar.xz" "$freetype.tar.xz" \
  36bc4f1cc413335368ee656c42afca65c5a3987e8768cc28cf11ba775e785a5f

git init -q "$work/x264-repo"
git -C "$work/x264-repo" fetch -q --depth=1 https://code.videolan.org/videolan/x264.git "$x264_revision"
git -C "$work/x264-repo" archive --format=tar.gz --prefix=x264/ --output="$work/$x264_archive" "$x264_revision"
tar -xf "$work/$x264_archive" -C "$work"
tar -xf "$sources/$ffmpeg.tar.xz" -C "$work"
tar -xf "$sources/$freetype.tar.xz" -C "$work"

prefix="$work/prefix"
export PKG_CONFIG_PATH="$prefix/lib/pkgconfig"

(
  cd "$work/$freetype"
  ./configure --prefix="$prefix" --enable-static --disable-shared \
    --without-brotli --without-bzip2 --without-harfbuzz --without-png --without-zlib
  make -j"$jobs" install
)
(
  cd "$work/x264"
  ./configure --prefix="$prefix" --enable-static --disable-cli
  make -j"$jobs" install
)
(
  cd "$work/$ffmpeg"
  ./configure "${ffmpeg_options[@]}"
  make -j"$jobs" "ffmpeg$extension" "ffprobe$extension"
)

mkdir -p "$target"
install -m 755 "$work/$ffmpeg/ffmpeg$extension" "$work/$ffmpeg/ffprobe$extension" "$target/"
cp "$work/$ffmpeg/COPYING.GPLv2" "$target/FFmpeg-COPYING.GPLv2"
cp "$work/x264/COPYING" "$target/x264-COPYING"
cp "$work/$freetype/LICENSE.TXT" "$target/FreeType-LICENSE.TXT"
tar -cf "$target/ffmpeg-sources.tar" \
  -C "$sources" "$ffmpeg.tar.xz" "$freetype.tar.xz" \
  -C "$work" "$x264_archive" \
  -C "$project/scripts" build-release-media.sh
printf '%s\n' "$recipe" > "$target/.recipe"
