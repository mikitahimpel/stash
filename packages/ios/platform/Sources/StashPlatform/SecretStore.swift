import Foundation
import Security
import Synchronization

/// Small secrets by name, such as the device token.
public protocol SecretStore: Sendable {
    func read(_ account: String) throws(KeychainError) -> Data?
    func write(_ value: Data, for account: String) throws(KeychainError)
    func delete(_ account: String) throws(KeychainError)
}

public enum KeychainError: Error, Equatable, Sendable {
    /// What `SecItem…` answered. `-34018` (`errSecMissingEntitlement`) means the build is not
    /// signed with the Keychain access group.
    case status(OSStatus)
}

/// Generic passwords in a shared Keychain access group, so the app writes the device token and
/// the share extension reads it.
public struct KeychainStore: SecretStore {
    public static let defaultService = "app.stash.device"

    let service: String
    let accessGroup: String

    public init(accessGroup: String, service: String = KeychainStore.defaultService) {
        self.accessGroup = accessGroup
        self.service = service
    }

    public func read(_ account: String) throws(KeychainError) -> Data? {
        var query = baseQuery(account)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        if status == errSecItemNotFound {
            return nil
        }
        guard status == errSecSuccess else {
            throw .status(status)
        }
        return item as? Data
    }

    public func write(_ value: Data, for account: String) throws(KeychainError) {
        let query = baseQuery(account)
        let update = [kSecValueData as String: value] as CFDictionary
        let updated = SecItemUpdate(query as CFDictionary, update)
        if updated == errSecSuccess {
            return
        }
        guard updated == errSecItemNotFound else {
            throw .status(updated)
        }
        var item = query
        item[kSecValueData as String] = value
        // After the first unlock, so a background upload and the share extension can read it on
        // a locked phone; this device only, so a backup restored elsewhere signs in again.
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let added = SecItemAdd(item as CFDictionary, nil)
        guard added == errSecSuccess else {
            throw .status(added)
        }
    }

    public func delete(_ account: String) throws(KeychainError) {
        let status = SecItemDelete(baseQuery(account) as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else {
            throw .status(status)
        }
    }

    private func baseQuery(_ account: String) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecAttrAccessGroup as String: accessGroup,
            kSecUseDataProtectionKeychain as String: true,
        ]
    }
}

/// A `SecretStore` in memory, for tests and SwiftUI previews.
public final class InMemorySecretStore: SecretStore {
    private let values = Mutex<[String: Data]>([:])

    public init() {}

    public func read(_ account: String) throws(KeychainError) -> Data? {
        values.withLock { $0[account] }
    }

    public func write(_ value: Data, for account: String) throws(KeychainError) {
        values.withLock { $0[account] = value }
    }

    public func delete(_ account: String) throws(KeychainError) {
        _ = values.withLock { $0.removeValue(forKey: account) }
    }
}
