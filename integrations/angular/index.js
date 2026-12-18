import { Injectable, InjectionToken, PLATFORM_ID, makeEnvironmentProviders, inject } from "@angular/core";
import { isPlatformBrowser } from "@angular/common";
import { BehaviorSubject } from "rxjs";
import { loadConsentUI } from "./loader.js";
export const CONSENTUI_OPTIONS = new InjectionToken("CONSENTUI_OPTIONS");
export class ConsentUIService {
  constructor() {
    this.options = inject(CONSENTUI_OPTIONS); this.platform = inject(PLATFORM_ID);
    this.choice = new BehaviorSubject(null); this.instance = null; this.active = true;
    this.change = event => this.choice.next(event.detail);
    if (isPlatformBrowser(this.platform)) {
      window.addEventListener("consentui:change", this.change);
      this.ready = loadConsentUI(this.options.project, this.options.src).then(value => { if (this.active) this.instance = value; return value; });
    } else this.ready = Promise.resolve(null);
  }
  open() { return this.instance?.open(); }
  ngOnDestroy() { this.active = false; if (isPlatformBrowser(this.platform)) window.removeEventListener("consentui:change", this.change); this.choice.complete(); }
}
Injectable()(ConsentUIService);
export function provideConsentUI(options) { return makeEnvironmentProviders([{ provide: CONSENTUI_OPTIONS, useValue: options }, ConsentUIService]); }
