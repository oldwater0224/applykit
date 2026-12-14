"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useRef, useEffect, useCallback } from "react";
import {
  globalSearch,
  type SearchResult,
} from "@/src/app/actions/searchAction";
import { createClient } from "@/src/lib/supabase/client";
import { LayoutGrid, Menu, Search, X } from "lucide-react";

const NAV_ITEMS = [
  { href: "/", label: "홈" },
  { href: "/companies", label: "스타트업" },
  { href: "/investments", label: "투자/M&A" },
  { href: "/investors", label: "투자자" },
  { href: "/programs", label: "지원사업" },
] as const;

// 모바일 메뉴의 로그인 사용자 항목 (데스크톱은 우측 영역에 같은 링크가 있다)
const MOBILE_ACCOUNT_ITEMS = [
  { href: "/applications", label: "내 지원서" },
  { href: "/account", label: "내 계정" },
] as const;

export default function GNB() {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(null);
  const [isLoggedIn, setIsLoggedIn] = useState<boolean | null>(null);
  const [isOrgAdmin, setIsOrgAdmin] = useState(false);

  const isActive = (href: string) => {
    if (href === "/") return pathname === "/";
    return pathname.startsWith(href);
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setSearchOpen(true);
        setTimeout(() => inputRef.current?.focus(), 50);
      }
      if (e.key === "Escape") setSearchOpen(false);
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    const supabase = createClient();

    async function checkAuth() {
      const { data: { session } } = await supabase.auth.getSession();
      const user = session?.user ?? null;
      setIsLoggedIn(!!user);

      if (user) {
        const { data: orgMember } = await supabase
          .from("org_members")
          .select("org_id")
          .eq("user_id", user.id)
          .maybeSingle();
        setIsOrgAdmin(!!orgMember);
      } else {
        setIsOrgAdmin(false);
      }
    }

    checkAuth();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setIsLoggedIn(!!session?.user);
      if (!session?.user) {
        setIsOrgAdmin(false);
      } else {
        supabase
          .from("org_members")
          .select("org_id")
          .eq("user_id", session.user.id)
          .maybeSingle()
          .then(({ data }) => setIsOrgAdmin(!!data));
      }
    });

    return () => subscription.unsubscribe();
  }, [pathname]);

  const handleLogout = async () => {
    const supabase = createClient();
    const confirmed = window.confirm("로그아웃 하시겠습니까?");
    if (!confirmed) return null;
    await supabase.auth.signOut();

    router.push("/");
  };
  const handleSearchInput = useCallback((value: string) => {
    setSearchQuery(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (value.trim().length < 1) {
      setResults([]);
      return;
    }
    setIsSearching(true);
    debounceRef.current = setTimeout(async () => {
      const res = await globalSearch(value);
      setResults(res);
      setIsSearching(false);
    }, 300);
  }, []);

  const handleResultClick = (result: SearchResult) => {
    setSearchOpen(false);
    setSearchQuery("");
    setResults([]);
    router.push(
      result.type === "company"
        ? `/companies/${result.id}`
        : `/investors/${result.id}`,
    );
  };
  if (pathname.startsWith("/dashboard")) return null;

  return (
    <header
      className="sticky top-0 z-50"
      style={{ backgroundColor: "var(--navy-900)" }}
    >
      <nav className="mx-auto flex h-12 max-w-(--max-width) items-center justify-between px-4 lg:px-6">
        {/* 로고 */}
        <Link href="/" className="mr-8 flex items-center gap-1.5">
          <span className="text-base font-bold text-(--text-primary)">
            Apply<span style={{ color: "var(--brand-500)" }}>Kit</span>
          </span>
        </Link>

        {/* 데스크탑 네비 */}
        <ul className="hidden items-center gap-0.5 md:flex">
          {NAV_ITEMS.map(({ href, label }) => (
            <li key={href}>
              <Link
                href={href}
                className="relative px-3 py-1.5 text-[13px] font-medium transition-colors"
                style={{
                  color: isActive(href) ? "var(--text-primary)" : "var(--text-muted)",
                }}
              >
                {label}
                {isActive(href) && (
                  <span
                    className="absolute inset-x-1 -bottom-3.25 h-0.5 rounded-full"
                    style={{ backgroundColor: "var(--brand-500)" }}
                  />
                )}
              </Link>
            </li>
          ))}
        </ul>

        {/* 우측: 검색 + 로그인 */}
        <div className="ml-auto hidden items-center gap-2 md:flex">
          <div ref={searchRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setSearchOpen(true);
                setTimeout(() => inputRef.current?.focus(), 50);
              }}
              className="flex h-7 w-52 items-center gap-1.5 rounded-md px-2.5 text-[12px] transition-all"
              style={{
                backgroundColor: searchOpen
                  ? "var(--navy-700)"
                  : "var(--navy-800)",
                color: "var(--text-muted)",
                border: searchOpen
                  ? "1px solid var(--navy-600)"
                  : "1px solid var(--navy-700)",
              }}
            >
              <Search size={14} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
              {searchOpen ? (
                <input
                  ref={inputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => handleSearchInput(e.target.value)}
                  placeholder="기업, 투자자 검색"
                  className="w-full bg-transparent text-[12px] text-(--text-primary) outline-none placeholder:text-(--text-muted)"
                />
              ) : (
                <>
                  <span>통합검색</span>
                  <kbd
                    className="ml-auto rounded px-1 py-0.5 text-xs sm:text-[11px]"
                    style={{
                      backgroundColor: "var(--navy-700)",
                      color: "var(--text-muted)",
                    }}
                  >
                    ⌘K
                  </kbd>
                </>
              )}
            </button>

            {/* 검색 결과 드롭다운 */}
            {searchOpen && searchQuery.length > 0 && (
              <div
                className="absolute right-0 top-9 w-80 overflow-hidden rounded-xl border shadow-xl"
                style={{
                  backgroundColor: "var(--card-bg)",
                  borderColor: "var(--hairline-strong)",
                }}
              >
                {isSearching ? (
                  <div className="flex items-center justify-center py-8">
                    <div
                      role="status"
                      aria-label="검색 중"
                      className="size-4 animate-spin rounded-full border-2 border-transparent border-t-(--brand-500)"
                    />
                  </div>
                ) : results.length === 0 ? (
                  <div
                    className="px-4 py-8 text-center text-[13px]"
                    style={{ color: "var(--text-muted)" }}
                  >
                    검색 결과가 없습니다
                  </div>
                ) : (
                  <div className="py-1">
                    {results.filter((r) => r.type === "company").length > 0 && (
                      <>
                        <div
                          className="px-3 py-1.5 text-xs sm:text-[11px] font-medium"
                          style={{ color: "var(--text-muted)" }}
                        >
                          스타트업
                        </div>
                        {results
                          .filter((r) => r.type === "company")
                          .map((r) => (
                            <button
                              key={r.id}
                              onClick={() => handleResultClick(r)}
                              className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] transition "
                            >
                              <span
                                aria-hidden="true"
                                className="flex size-6 shrink-0 items-center justify-center rounded-sm border border-(--hairline) bg-white/[0.04] text-xs sm:text-[11px] font-medium text-(--text-muted)"
                              >
                                S
                              </span>
                              <div className="min-w-0 flex-1">
                                <p
                                  className="truncate font-medium"
                                  style={{ color: "var(--text-primary)" }}
                                >
                                  {r.name}
                                </p>
                                {r.subtitle && (
                                  <p
                                    className="truncate text-xs sm:text-[11px]"
                                    style={{ color: "var(--text-muted)" }}
                                  >
                                    {r.subtitle}
                                  </p>
                                )}
                              </div>
                            </button>
                          ))}
                      </>
                    )}
                    {results.filter((r) => r.type === "investor").length >
                      0 && (
                      <>
                        <div
                          className="px-3 py-1.5 text-xs sm:text-[11px] font-medium"
                          style={{ color: "var(--text-muted)" }}
                        >
                          투자자
                        </div>
                        {results
                          .filter((r) => r.type === "investor")
                          .map((r) => (
                            <button
                              key={r.id}
                              onClick={() => handleResultClick(r)}
                              className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] transition"
                            >
                              <span
                                aria-hidden="true"
                                className="flex size-6 shrink-0 items-center justify-center rounded-sm border border-(--hairline) bg-white/[0.04] text-xs sm:text-[11px] font-medium text-(--text-muted)"
                              >
                                V
                              </span>
                              <div className="min-w-0 flex-1">
                                <p
                                  className="truncate font-medium"
                                  style={{ color: "var(--text-primary)" }}
                                >
                                  {r.name}
                                </p>
                                {r.subtitle && (
                                  <p
                                    className="truncate text-xs sm:text-[11px]"
                                    style={{ color: "var(--text-muted)" }}
                                  >
                                    {r.subtitle}
                                  </p>
                                )}
                              </div>
                            </button>
                          ))}
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
          {isOrgAdmin && (
            <Link
              href="/dashboard"
              className="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[12px] font-medium transition"
              style={{
                backgroundColor: "var(--brand-500)",
                color: "#fff",
              }}
            >
              <LayoutGrid size={14} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
              대시보드
            </Link>
          )}
          {isLoggedIn && (
            <Link
              href="/account"
              aria-current={isActive("/account") ? "page" : undefined}
              className="rounded-md px-3 py-1 text-xs sm:text-[12px] font-medium transition"
              style={{
                color: isActive("/account")
                  ? "var(--text-primary)"
                  : "var(--text-muted)",
              }}
            >
              내 계정
            </Link>
          )}
          {isLoggedIn ? (
            <button
              onClick={handleLogout}
              className="rounded-md px-3 py-1 text-[12px] font-medium transition"
              style={{ color: "var(--text-muted)" }}
            >
              로그아웃
            </button>
          ) : (
            <Link
              href="/login"
              className="rounded-md px-3 py-1 text-[12px] font-medium transition"
              style={{ color: "var(--text-muted)" }}
            >
              로그인
            </Link>
          )}
        </div>

        {/* 모바일 햄버거 */}
        <button
          type="button"
          onClick={() => setMobileOpen(!mobileOpen)}
          className="flex size-8 items-center justify-center rounded-md md:hidden"
          style={{ color: "var(--text-muted)" }}
          aria-label="메뉴"
        >
          {mobileOpen ? (
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <Menu size={16} strokeWidth={1.5} aria-hidden="true" />
          )}
        </button>
      </nav>

      {/* 모바일 메뉴 */}
      {mobileOpen && (
        <div
          className="border-t px-4 pb-4 pt-2 md:hidden"
          style={{
            backgroundColor: "var(--navy-900)",
            borderColor: "var(--navy-700)",
          }}
        >
          <div className="mb-3">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => handleSearchInput(e.target.value)}
              placeholder="기업, 투자자 검색"
              className="w-full rounded-md px-3 py-2 text-[13px] text-(--text-primary) outline-none placeholder:text-(--text-muted)"
              style={{
                backgroundColor: "var(--navy-800)",
                border: "1px solid var(--navy-700)",
              }}
            />
            {searchQuery.length > 0 && results.length > 0 && (
              <div className="mt-1 space-y-0.5">
                {results.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => {
                      handleResultClick(r);
                      setMobileOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px]"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    <span
                      className="text-xs sm:text-[11px]"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {r.type === "company" ? "기업" : "투자"}
                    </span>
                    <span className="truncate">{r.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <ul className="space-y-0.5">
            {NAV_ITEMS.map(({ href, label }) => (
              <li key={href}>
                <Link
                  href={href}
                  onClick={() => setMobileOpen(false)}
                  className="block rounded-md px-3 py-2 text-[13px] font-medium transition-colors"
                  style={{
                    color: isActive(href) ? "var(--text-primary)" : "var(--text-muted)",
                    backgroundColor: isActive(href)
                      ? "var(--navy-800)"
                      : "transparent",
                  }}
                >
                  {label}
                </Link>
              </li>
            ))}
            {isOrgAdmin && (
              <li>
                <Link
                  href="/dashboard"
                  onClick={() => setMobileOpen(false)}
                  className="flex items-center gap-1.5 rounded-md px-3 py-2 text-[13px] font-medium transition-colors"
                  style={{
                    color: "#fff",
                    backgroundColor: "var(--brand-500)",
                  }}
                >
                  <LayoutGrid size={14} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
                  대시보드
                </Link>
              </li>
            )}
          </ul>

          {/* 계정 메뉴: 데스크톱 우측 영역과 같은 링크·핸들러를 쓴다 (기능명세서-회원탈퇴 D10) */}
          {isLoggedIn !== null && (
            <ul
              aria-label="계정 메뉴"
              className="mt-2 space-y-0.5 border-t pt-2"
              style={{ borderColor: "var(--navy-700)" }}
            >
              {isLoggedIn ? (
                <>
                  {MOBILE_ACCOUNT_ITEMS.map(({ href, label }) => (
                    <li key={href}>
                      <Link
                        href={href}
                        onClick={() => setMobileOpen(false)}
                        aria-current={isActive(href) ? "page" : undefined}
                        className="block rounded-md px-3 py-2 text-xs sm:text-[13px] font-medium transition-colors"
                        style={{
                          color: isActive(href)
                            ? "var(--text-primary)"
                            : "var(--text-muted)",
                          backgroundColor: isActive(href)
                            ? "var(--navy-800)"
                            : "transparent",
                        }}
                      >
                        {label}
                      </Link>
                    </li>
                  ))}
                  <li>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileOpen(false);
                        void handleLogout();
                      }}
                      className="block w-full rounded-md px-3 py-2 text-left text-xs sm:text-[13px] font-medium transition-colors"
                      style={{ color: "var(--text-muted)" }}
                    >
                      로그아웃
                    </button>
                  </li>
                </>
              ) : (
                <li>
                  <Link
                    href="/login"
                    onClick={() => setMobileOpen(false)}
                    className="block rounded-md px-3 py-2 text-xs sm:text-[13px] font-medium transition-colors"
                    style={{ color: "var(--text-muted)" }}
                  >
                    로그인
                  </Link>
                </li>
              )}
            </ul>
          )}
        </div>
      )}
    </header>
  );
}
