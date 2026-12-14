import { useCallback, useEffect, useState } from "react";

const COOKIE_NAME = "sbarOwnashop";

function getCookie(name: string): string | null {
	if (typeof document === "undefined") return null;
	const prefix = `${encodeURIComponent(name)}=`;
	const entry = document.cookie
		.split(";")
		.map((part) => part.trim())
		.find((part) => part.startsWith(prefix));
	return entry ? decodeURIComponent(entry.slice(prefix.length)) : null;
}

function setCookie(name: string, value: string, days = 365) {
	if (typeof document === "undefined") return;
	const expires = new Date(Date.now() + days * 864e5).toUTCString();
	const secure =
		typeof location !== "undefined" && location.protocol === "https:"
			? "; Secure"
			: "";
	document.cookie = `${name}=${encodeURIComponent(value)}; expires=${expires}; path=/; SameSite=Lax${secure}`;
}

export default function useSidebar(initialOpen = false) {
	const [isOpenSidebar, setIsOpenSidebar] = useState(() => {
		const saved = getCookie(COOKIE_NAME);
		if (saved === "true") return true;
		if (saved === "false") return false;
		return initialOpen;
	});

	useEffect(() => {
		setCookie(COOKIE_NAME, String(isOpenSidebar));
	}, [isOpenSidebar]);

	const toggleSidebar = useCallback(() => {
		setIsOpenSidebar((open) => !open);
	}, []);

	return {
		isOpenSidebar,
		setIsOpenSidebar,
		toggleSidebar,
	};
}