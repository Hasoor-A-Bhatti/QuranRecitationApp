import AuthenticationServices
import Capacitor
import CryptoKit
import Security
import UIKit

/// Apple/Google/Microsoft sign-in and the Keychain session token. Apple frameworks only.
@objc(NativeAuthPlugin)
class NativeAuthPlugin: CAPPlugin, CAPBridgedPlugin, ASWebAuthenticationPresentationContextProviding,
    ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    let identifier = "NativeAuthPlugin"
    let jsName = "NativeAuth"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "signInWithWebProvider", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "signInWithApple", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getSessionToken", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setSessionToken", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearSessionToken", returnType: CAPPluginReturnPromise),
    ]

    private var webSession: ASWebAuthenticationSession?
    private var appleCall: CAPPluginCall?

    private var keyWindow: UIWindow {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let scene = scenes.first { $0.activationState == .foregroundActive } ?? scenes.first
        return scene?.windows.first { $0.isKeyWindow } ?? bridge?.viewController?.view.window ?? UIWindow()
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { keyWindow }
    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor { keyWindow }

    // MARK: - Google / Microsoft

    @objc func signInWithWebProvider(_ call: CAPPluginCall) {
        guard let raw = call.getString("url"), let url = URL(string: raw), url.scheme == "https",
              let scheme = call.getString("callbackScheme"), !scheme.isEmpty else {
            call.reject("An https url and a callbackScheme are required", "invalid_request")
            return
        }
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: scheme) { [weak self] callback, error in
                DispatchQueue.main.async {
                    self?.webSession = nil
                    if let callback {
                        call.resolve(["callbackUrl": callback.absoluteString])
                    } else if (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin {
                        call.reject("Sign-in was cancelled", "cancelled")
                    } else {
                        call.reject(error?.localizedDescription ?? "Sign-in failed", "failed")
                    }
                }
            }
            session.presentationContextProvider = self
            session.prefersEphemeralWebBrowserSession = false
            self.webSession?.cancel()
            self.webSession = session
            if !session.start() {
                self.webSession = nil
                call.reject("Could not open the sign-in window", "failed")
            }
        }
    }

    // MARK: - Sign in with Apple

    @objc func signInWithApple(_ call: CAPPluginCall) {
        guard let nonce = call.getString("nonce"), !nonce.isEmpty else {
            call.reject("nonce is required", "invalid_request")
            return
        }
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            guard self.appleCall == nil else {
                call.reject("Sign-in is already in progress", "failed")
                return
            }
            let request = ASAuthorizationAppleIDProvider().createRequest()
            request.requestedScopes = [.fullName, .email]
            request.nonce = SHA256.hash(data: Data(nonce.utf8)).map { String(format: "%02x", $0) }.joined()
            let controller = ASAuthorizationController(authorizationRequests: [request])
            controller.delegate = self
            controller.presentationContextProvider = self
            self.appleCall = call
            controller.performRequests()
        }
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let call = appleCall else { return }
        appleCall = nil
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let tokenData = credential.identityToken,
              let identityToken = String(data: tokenData, encoding: .utf8) else {
            call.reject("Apple did not return an identity token", "failed")
            return
        }
        var fullName: [String: Any] = [:]
        if let given = credential.fullName?.givenName { fullName["givenName"] = given }
        if let family = credential.fullName?.familyName { fullName["familyName"] = family }
        var result: PluginCallResultData = ["identityToken": identityToken, "fullName": fullName]
        if let data = credential.authorizationCode, let code = String(data: data, encoding: .utf8) {
            result["authorizationCode"] = code
        }
        if let email = credential.email { result["email"] = email }
        call.resolve(result)
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        guard let call = appleCall else { return }
        appleCall = nil
        switch (error as? ASAuthorizationError)?.code {
        case .canceled:
            call.reject("Sign-in was cancelled", "cancelled")
        case .unknown:
            // Error 1000: the build is not signed with the Sign in with Apple capability.
            call.reject("Sign in with Apple is not available in this build", "entitlement_missing")
        default:
            call.reject(error.localizedDescription, "failed")
        }
    }

    // MARK: - Keychain session token

    private var tokenQuery: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "com.minnatussamee.app.auth",
            kSecAttrAccount as String: "session_token",
        ]
    }

    @objc func getSessionToken(_ call: CAPPluginCall) {
        var query = tokenQuery
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        if status == errSecSuccess, let data = item as? Data, let token = String(data: data, encoding: .utf8) {
            call.resolve(["token": token])
        } else if status == errSecItemNotFound {
            call.resolve()
        } else {
            call.reject("Keychain read failed (\(status))", "keychain")
        }
    }

    @objc func setSessionToken(_ call: CAPPluginCall) {
        guard let token = call.getString("token"), !token.isEmpty else {
            call.reject("token is required", "invalid_request")
            return
        }
        SecItemDelete(tokenQuery as CFDictionary)
        var attributes = tokenQuery
        attributes[kSecValueData as String] = Data(token.utf8)
        attributes[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(attributes as CFDictionary, nil)
        if status == errSecSuccess {
            call.resolve()
        } else {
            call.reject("Keychain write failed (\(status))", "keychain")
        }
    }

    @objc func clearSessionToken(_ call: CAPPluginCall) {
        let status = SecItemDelete(tokenQuery as CFDictionary)
        if status == errSecSuccess || status == errSecItemNotFound {
            call.resolve()
        } else {
            call.reject("Keychain delete failed (\(status))", "keychain")
        }
    }
}
